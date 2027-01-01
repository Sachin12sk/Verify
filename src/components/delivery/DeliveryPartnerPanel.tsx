import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  ExternalLink,
  History,
  Inbox,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Truck,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { resolveApiUrl } from '../../services/apiClient';
import {
  DeliveryApiError,
  deliveryPartnerApi,
  setActivePartnerToken,
} from '../../services/deliveryPartnerApi';
import { subscribeSseStream } from '../../services/realtimeClient';
import { formatISTDateTime } from '../../services/deliverySchedule';
import {
  buildGoogleMapsTurnByTurnUrl,
  DeviceGpsError,
  DeviceGpsFix,
  getCurrentDeviceLocationWithFallback,
  getGpsErrorGuidance,
  getSafeGoogleMapsUrl,
  GpsErrorCode,
  haversineMeters,
  isValidCoordinatePair,
  mapGeolocationError,
  normalizePosition,
  observeGeolocationPermission,
  queryGeolocationPermission,
} from '../../services/geolocationService';
import { formatRupees } from '../../services/pricingEngine';
import { formatPaymentLabel, formatWeightKg } from '../../services/whatsappOrder';
import {
  ATTENDANCE_REQUIRED_MESSAGE_HI,
  DeliveryAttendanceRecord,
  DeliveryDutyStatus,
  DeliveryPartnerCancellationRequest,
  DeliveryPartnerOrder,
  DeliveryPartnerPublic,
  DeliveryPartnerSession,
} from '../../types/deliveryPartner';
import { VegifyLogo } from '../VegifyLogo';
import { DeliveryPartnerLoginPage } from './DeliveryPartnerLoginPage';
import {
  LocationActionIntent,
  LocationPermissionModal,
} from './LocationPermissionModal';

interface DeliveryPartnerAppProps {
  onExitToStore: () => void;
}

type PartnerSection = 'assigned' | 'received' | 'completed' | 'cancellations';

const QUICK_PARTNER_CANCEL_REASONS = [
  'Customer not reachable on phone',
  'Customer requested cancellation at doorstep',
  'Incomplete or unreachable delivery address',
  'Vehicle issue or safety concern',
];

function formatISTDateLive(ms: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatISTTimeLive(ms: number): string {
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(ms)) + ' IST'
  );
}

function formatDuration(minutes?: number | null): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
    return '—';
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return `${h}h ${m}m`;
}

function openExternalMapsUrl(url: string): void {
  const safe = getSafeGoogleMapsUrl(url);
  if (!safe) return;
  const anchor = document.createElement('a');
  anchor.href = safe;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function playNewOrderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Autoplay policy or unsupported audio context — fail silently
  }
}

const GPS_UPLOAD_MIN_INTERVAL_MS = 15000;
const GPS_UPLOAD_MIN_DISTANCE_M = 10;
const GPS_UPLOAD_HEARTBEAT_MS = 45000;

export const DeliveryPartnerApp: React.FC<DeliveryPartnerAppProps> = ({
  onExitToStore,
}) => {
  const { showToast } = useStore();
  // Kept strictly in React/JS memory — never persisted to localStorage/sessionStorage
  const [token, setToken] = useState<string | null>(null);
  const [partner, setPartner] = useState<DeliveryPartnerPublic | null>(null);
  const [dutyStatus, setDutyStatus] = useState<DeliveryDutyStatus>('off_duty');
  const [activeAttendance, setActiveAttendance] =
    useState<DeliveryAttendanceRecord | null>(null);
  const [history, setHistory] = useState<DeliveryAttendanceRecord[]>([]);
  const [orders, setOrders] = useState<DeliveryPartnerOrder[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<
    DeliveryPartnerCancellationRequest[]
  >([]);
  const [activeSection, setActiveSection] = useState<PartnerSection>('assigned');
  const [loadingData, setLoadingData] = useState(false);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  // Partner Cancellation Request Modal
  const [cancelOrder, setCancelOrder] = useState<DeliveryPartnerOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelRemarks, setCancelRemarks] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Live GPS Tracking state (strictly active ONLY during an Out for Delivery order)
  const [currentGps, setCurrentGps] = useState<DeviceGpsFix | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsErrorCode, setGpsErrorCode] = useState<GpsErrorCode | null>(null);
  const [gpsPermissionState, setGpsPermissionState] = useState<
    PermissionState | 'unsupported'
  >('prompt');
  const [gpsBusyOrderId, setGpsBusyOrderId] = useState<string | null>(null);
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncNetworkError, setSyncNetworkError] = useState<string | null>(null);
  const [readyNavLink, setReadyNavLink] = useState<{ orderId: string; url: string } | null>(null);
  const [permModal, setPermModal] = useState<{
    open: boolean;
    mode: 'explain' | 'error';
    intent: LocationActionIntent;
    order: DeliveryPartnerOrder | null;
    errorCode?: GpsErrorCode | null;
  }>({
    open: false,
    mode: 'explain',
    intent: 'navigate',
    order: null,
    errorCode: null,
  });

  // Real-time New Order Assigned notification state
  const [newOrderAlert, setNewOrderAlert] = useState<{
    orderId: string;
    customerName: string;
    area: string;
    total: number;
    isReassign?: boolean;
  } | null>(null);
  const [freshOrderIds, setFreshOrderIds] = useState<Record<string, true>>({});

  const watchIdRef = useRef<number | null>(null);
  const trackingOrderIdRef = useRef<string | null>(null);
  const lastUploadRef = useRef<{ lat: number; lng: number; atMs: number } | null>(null);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  // Passively observe browser geolocation permission changes (NEVER triggers a prompt!)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsPermissionState('unsupported');
      return;
    }
    return observeGeolocationPermission((state) => {
      setGpsPermissionState(state);
      if (state === 'granted') {
        setGpsError((prev) => (prev ? null : prev));
        setGpsErrorCode((prev) => (prev === 'permission_denied' ? null : prev));
      }
    });
  }, []);

  const stopLiveTracking = useCallback(
    async (notifyServerReason?: string) => {
      const activeOrderId = trackingOrderIdRef.current;
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      watchIdRef.current = null;
      trackingOrderIdRef.current = null;
      lastUploadRef.current = null;
      setTrackingOrderId(null);
      setSyncNetworkError(null);

      const activeToken = tokenRef.current;
      if (activeOrderId && activeToken && notifyServerReason) {
        try {
          await deliveryPartnerApi.stopOrderLocation(
            activeToken,
            activeOrderId,
            notifyServerReason
          );
        } catch {
          // Best-effort stop signal; server also auto-stops on terminal transitions
        }
      }
    },
    []
  );

  // Stop watching GPS cleanly on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const uploadLocationFix = useCallback(
    async (orderId: string, fix: DeviceGpsFix, force = false) => {
      const activeToken = tokenRef.current;
      if (!activeToken) return;
      const prev = lastUploadRef.current;
      const now = Date.now();
      if (prev && !force) {
        const elapsed = now - prev.atMs;
        const moved = haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
        const shouldSend =
          (elapsed >= GPS_UPLOAD_MIN_INTERVAL_MS && moved >= GPS_UPLOAD_MIN_DISTANCE_M) ||
          elapsed >= GPS_UPLOAD_HEARTBEAT_MS;
        if (!shouldSend) return;
      }
      lastUploadRef.current = { lat: fix.lat, lng: fix.lng, atMs: now };
      try {
        const res = await deliveryPartnerApi.updateOrderLocation(activeToken, orderId, {
          lat: fix.lat,
          lng: fix.lng,
          accuracyMeters: fix.accuracyMeters,
          heading: fix.heading,
          speedKmh: fix.speedKmh,
        });
        setLastSyncedAt(res.location.updatedAt);
        setSyncNetworkError(null);
      } catch (err) {
        if (err instanceof DeliveryApiError) {
          if (err.code === 'TRACKING_INACTIVE' || err.status === 403 || err.status === 404) {
            await stopLiveTracking();
            return;
          }
        }
        setSyncNetworkError(
          err instanceof Error
            ? err.message
            : 'Network issue sending GPS update. Retrying automatically on next move.'
        );
      }
    },
    [stopLiveTracking]
  );

  const startLiveTracking = useCallback(
    async (
      order: DeliveryPartnerOrder,
      prefetchedFix?: DeviceGpsFix
    ): Promise<boolean> => {
      if (!tokenRef.current) return false;
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const msg = 'GPS geolocation is not supported on this device or browser.';
        setGpsError(msg);
        setGpsErrorCode('unsupported');
        showToast(msg, 'error');
        return false;
      }

      if (trackingOrderIdRef.current && trackingOrderIdRef.current !== order.id) {
        await stopLiveTracking('Switched active delivery');
      }

      setGpsError(null);
      setGpsErrorCode(null);
      setSyncNetworkError(null);
      setGpsBusyOrderId(order.id);
      try {
        const firstFix =
          prefetchedFix ?? (await getCurrentDeviceLocationWithFallback());
        setCurrentGps(firstFix);
        setGpsPermissionState('granted');
        trackingOrderIdRef.current = order.id;
        setTrackingOrderId(order.id);
        lastUploadRef.current = null;
        await uploadLocationFix(order.id, firstFix, true);

        if (watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current);
        }
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            try {
              const fix = normalizePosition(pos);
              setCurrentGps(fix);
              setGpsError(null);
              setGpsErrorCode(null);
              if (trackingOrderIdRef.current === order.id) {
                void uploadLocationFix(order.id, fix, false);
              }
            } catch (normErr) {
              setGpsError(normErr instanceof Error ? normErr.message : 'Invalid GPS fix.');
              setGpsErrorCode('invalid_coords');
            }
          },
          (geoErr) => {
            const mapped = mapGeolocationError(geoErr);
            setGpsError(mapped.message);
            setGpsErrorCode(mapped.code);
            if (mapped.code === 'permission_denied') {
              setGpsPermissionState('denied');
              void stopLiveTracking('Location permission revoked');
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 15000,
          }
        );
        return true;
      } catch (err) {
        const code: GpsErrorCode =
          err instanceof DeviceGpsError ? err.code : 'position_unavailable';
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to access GPS. Please enable Location permission.';
        setGpsError(msg);
        setGpsErrorCode(code);
        if (code === 'permission_denied') setGpsPermissionState('denied');
        showToast(msg, 'error');
        return false;
      } finally {
        setGpsBusyOrderId(null);
      }
    },
    [showToast, stopLiveTracking, uploadLocationFix]
  );

  // Auto-stop live tracking if the tracked order is no longer Out for Delivery or duty goes Off Duty
  useEffect(() => {
    const activeId = trackingOrderIdRef.current;
    if (!activeId) return;
    if (dutyStatus !== 'on_duty') {
      void stopLiveTracking('Partner went off duty');
      return;
    }
    const order = orders.find((o) => o.id === activeId);
    if (!order || order.status !== 'Out for Delivery') {
      void stopLiveTracking('Order no longer Out for Delivery');
    }
  }, [orders, dutyStatus, stopLiveTracking]);

  const executeLocationAction = async (
    order: DeliveryPartnerOrder,
    intent: LocationActionIntent
  ) => {
    setGpsError(null);
    setGpsErrorCode(null);
    setGpsBusyOrderId(order.id);
    const destAddress = [order.street, order.areaMohalla, order.city]
      .filter(Boolean)
      .join(', ');

    try {
      // Check device GPS availability & permission by requesting genuine device coordinates
      const fix = await getCurrentDeviceLocationWithFallback();
      setCurrentGps(fix);
      setGpsPermissionState('granted');
      setPermModal((prev) => ({ ...prev, open: false }));

      if (intent === 'start_delivery') {
        if (!tokenRef.current) return;
        setOrderBusyId(order.id);
        try {
          const res = await deliveryPartnerApi.startOrder(tokenRef.current, order.id);
          setOrders((prev) =>
            prev.map((o) => (o.id === res.order.id ? res.order : o))
          );
          const startedLive = await startLiveTracking(res.order, fix);
          showToast(
            startedLive
              ? `Delivery started for ${order.id}. Live GPS sharing is active for Admin.`
              : `Delivery started for ${order.id}.`,
            'success'
          );
        } finally {
          setOrderBusyId(null);
        }
        return;
      }

      const navUrl = buildGoogleMapsTurnByTurnUrl({
        destinationLat: order.gpsLat,
        destinationLng: order.gpsLng,
        destinationAddress: destAddress,
        originLat: fix.lat,
        originLng: fix.lng,
        navigate: true,
      });
      if (!navUrl) {
        showToast('Customer location details are incomplete for navigation.', 'error');
        return;
      }
      if (intent === 'live_navigate' && order.status === 'Out for Delivery') {
        await startLiveTracking(order, fix);
      }
      setReadyNavLink({ orderId: order.id, url: navUrl });
      openExternalMapsUrl(navUrl);
      showToast('Opening Google Maps turn-by-turn navigation…', 'success');
    } catch (err) {
      if (err instanceof DeliveryApiError) {
        if (err.code === 'ATTENDANCE_REQUIRED') {
          setDutyStatus('off_duty');
          setActiveAttendance(null);
          showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
          return;
        }
        if (err.status === 401) {
          handleSessionExpired();
          return;
        }
        showToast(err.message, 'error');
        return;
      }
      const code: GpsErrorCode =
        err instanceof DeviceGpsError ? err.code : 'position_unavailable';
      const guidance = getGpsErrorGuidance(code);
      const msg = err instanceof Error ? err.message : guidance.titleEn;
      setGpsError(msg);
      setGpsErrorCode(code);
      if (code === 'permission_denied') setGpsPermissionState('denied');
      if (code === 'unsupported') setGpsPermissionState('unsupported');

      const fallbackUrl = buildGoogleMapsTurnByTurnUrl({
        destinationLat: order.gpsLat,
        destinationLng: order.gpsLng,
        destinationAddress: destAddress,
        navigate: true,
      });
      if (fallbackUrl && intent !== 'start_delivery') {
        setReadyNavLink({ orderId: order.id, url: fallbackUrl });
      }
      setPermModal({
        open: true,
        mode: 'error',
        intent,
        order,
        errorCode: code,
      });
    } finally {
      setGpsBusyOrderId(null);
    }
  };

  // Only triggers GPS permission AFTER partner clicks Navigate to Customer, Live Navigation, or Start Delivery
  const beginLocationAction = async (
    order: DeliveryPartnerOrder,
    intent: LocationActionIntent
  ) => {
    if (intent === 'start_delivery' && dutyStatus !== 'on_duty') {
      showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
      return;
    }
    const perm = await queryGeolocationPermission();
    setGpsPermissionState(perm);

    if (perm === 'unsupported') {
      setGpsErrorCode('unsupported');
      setGpsError('GPS is not supported in this browser or device.');
      setPermModal({
        open: true,
        mode: 'error',
        intent,
        order,
        errorCode: 'unsupported',
      });
      return;
    }

    if (perm === 'denied') {
      setGpsErrorCode('permission_denied');
      setGpsError(getGpsErrorGuidance('permission_denied').titleEn);
      setPermModal({
        open: true,
        mode: 'error',
        intent,
        order,
        errorCode: 'permission_denied',
      });
      return;
    }

    if (perm === 'prompt') {
      setPermModal({
        open: true,
        mode: 'explain',
        intent,
        order,
        errorCode: null,
      });
      return;
    }

    // Already granted — retrieve actual device GPS coordinates immediately
    await executeLocationAction(order, intent);
  };

  const handleStartDeliveryWithoutGps = async (order: DeliveryPartnerOrder) => {
    if (!tokenRef.current) return;
    setPermModal((prev) => ({ ...prev, open: false }));
    setOrderBusyId(order.id);
    try {
      const res = await deliveryPartnerApi.startOrder(tokenRef.current, order.id);
      setOrders((prev) =>
        prev.map((o) => (o.id === res.order.id ? res.order : o))
      );
      showToast(
        `Delivery started for ${order.id}. Live GPS is paused — enable Location and tap "Retry Location Permission" to share live location.`,
        'info'
      );
    } catch (err) {
      if (err instanceof DeliveryApiError) {
        if (err.code === 'ATTENDANCE_REQUIRED') {
          setDutyStatus('off_duty');
          setActiveAttendance(null);
          showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
          return;
        }
        if (err.status === 401) {
          handleSessionExpired();
          return;
        }
      }
      showToast(
        err instanceof Error ? err.message : 'Unable to start delivery.',
        'error'
      );
    } finally {
      setOrderBusyId(null);
    }
  };

  // Sync URL hash cleanly between #/delivery/login and #/delivery/<section>
  useEffect(() => {
    const targetHash = token
      ? dutyStatus !== 'on_duty'
        ? '#/delivery/attendance'
        : `#/delivery/${activeSection}`
      : '#/delivery/login';
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [token, dutyStatus, activeSection]);

  // Live IST clock tick
  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [token]);

  const handleSessionExpired = useCallback(() => {
    void stopLiveTracking();
    setActivePartnerToken(null);
    setToken(null);
    setPartner(null);
    setDutyStatus('off_duty');
    setActiveAttendance(null);
    setHistory([]);
    setOrders([]);
    setCancellationRequests([]);
    setNewOrderAlert(null);
    setFreshOrderIds({});
    showToast('Session expired. Please sign in again.', 'info');
  }, [showToast, stopLiveTracking]);

  const syncAll = useCallback(
    async (activeToken: string, silent = false) => {
      if (!silent) setLoadingData(true);
      try {
        const [meRes, statusRes, historyRes, ordersRes] = await Promise.all([
          deliveryPartnerApi.me(activeToken),
          deliveryPartnerApi.getAttendanceStatus(activeToken),
          deliveryPartnerApi.getAttendanceHistory(activeToken, 30),
          deliveryPartnerApi.getAssignedOrders(activeToken),
        ]);
        const serverMs = Date.parse(statusRes.serverTimeIso);
        if (Number.isFinite(serverMs)) {
          setClockOffsetMs(serverMs - Date.now());
        }
        setPartner(meRes.partner);
        setDutyStatus(statusRes.dutyStatus);
        setActiveAttendance(statusRes.activeAttendance);
        setHistory(historyRes.records);
        setOrders(ordersRes.orders);
        setCancellationRequests(ordersRes.cancellationRequests ?? []);
      } catch (err) {
        if (
          err instanceof DeliveryApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          handleSessionExpired();
        } else if (!silent) {
          showToast(
            err instanceof Error ? err.message : 'Unable to refresh data.',
            'error'
          );
        }
      } finally {
        if (!silent) setLoadingData(false);
      }
    },
    [handleSessionExpired, showToast]
  );

  useEffect(() => {
    if (!token) return;
    syncAll(token, false);
  }, [token, syncAll]);

  // Real-time authenticated SSE stream strictly scoped to this Delivery Partner
  useEffect(() => {
    if (!token || !partner) return;
    const myPartnerId = partner.partnerId;

    const upsertOrder = (incoming: DeliveryPartnerOrder) => {
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.id === incoming.id);
        if (idx === -1) return [incoming, ...prev];
        const next = [...prev];
        next[idx] = incoming;
        return next;
      });
    };

    const handle = subscribeSseStream({
      url: resolveApiUrl('/api/delivery/events'),
      token,
      onEvent: (event, raw) => {
        const data =
          raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

        if (event === 'order:assigned') {
          const incoming = data.order as DeliveryPartnerOrder | undefined;
          if (!incoming || !incoming.id) return;
          upsertOrder(incoming);
          setFreshOrderIds((prev) => ({ ...prev, [incoming.id]: true }));
          const isReassign = Boolean(data.isReassign);
          setNewOrderAlert({
            orderId: incoming.id,
            customerName: incoming.customerName,
            area: incoming.areaMohalla || incoming.street || '',
            total: incoming.total,
            isReassign,
          });
          playNewOrderChime();
          showToast(
            isReassign
              ? `Order Reassigned to You: ${incoming.id} (${incoming.customerName})`
              : `New Order Assigned: ${incoming.id} (${incoming.customerName})`,
            'success'
          );
        } else if (event === 'order:reassigned_out') {
          const removedId =
            typeof data.orderId === 'string' ? data.orderId : '';
          if (!removedId) return;
          setOrders((prev) => prev.filter((o) => o.id !== removedId));
          setFreshOrderIds((prev) => {
            if (!prev[removedId]) return prev;
            const copy = { ...prev };
            delete copy[removedId];
            return copy;
          });
          setNewOrderAlert((prev) =>
            prev?.orderId === removedId ? null : prev
          );
          if (trackingOrderIdRef.current === removedId) {
            void stopLiveTracking('Order reassigned by Admin');
          }
          showToast(
            `Order ${removedId} was ${data.reason === 'unassigned' ? 'unassigned' : 'reassigned'} by Admin.`,
            'info'
          );
        } else if (event === 'order:updated') {
          const incoming = data.order as DeliveryPartnerOrder | undefined;
          if (!incoming || !incoming.id) return;
          if (
            incoming.assignedPartnerId &&
            incoming.assignedPartnerId !== myPartnerId
          ) {
            setOrders((prev) => prev.filter((o) => o.id !== incoming.id));
            return;
          }
          upsertOrder(incoming);
          if (
            incoming.status === 'Accepted by Delivery Partner' ||
            incoming.status === 'Out for Delivery' ||
            incoming.status === 'Delivered' ||
            incoming.status === 'Cancelled'
          ) {
            setFreshOrderIds((prev) => {
              if (!prev[incoming.id]) return prev;
              const copy = { ...prev };
              delete copy[incoming.id];
              return copy;
            });
          }
        } else if (event === 'attendance:updated') {
          if (data.dutyStatus === 'on_duty' || data.dutyStatus === 'off_duty') {
            setDutyStatus(data.dutyStatus);
          }
          if (data.dutyStatus === 'off_duty') {
            setActiveAttendance(null);
          } else if (data.attendance && typeof data.attendance === 'object') {
            setActiveAttendance(data.attendance as DeliveryAttendanceRecord);
          }
        } else if (event === 'cancellation:updated') {
          void syncAll(token, true);
        }
      },
      onReconnect: () => {
        void syncAll(token, true);
      },
      onAuthError: () => {
        handleSessionExpired();
      },
    });

    return () => handle.close();
  }, [token, partner, syncAll, showToast, stopLiveTracking, handleSessionExpired]);

  // Low-frequency fallback safety poll (60s) — real-time SSE handles instant delivery
  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncAll(token, true);
      }
    }, 60000);
    return () => window.clearInterval(id);
  }, [token, syncAll]);

  const handleAuthenticated = (sess: DeliveryPartnerSession) => {
    setActivePartnerToken(sess.token);
    setToken(sess.token);
    setPartner(sess.partner);
    setDutyStatus(sess.dutyStatus);
    setActiveAttendance(sess.activeAttendance);
    setActiveSection('assigned');
    showToast(`Welcome, ${sess.partner.fullName}`, 'success');
  };

  const handleLogout = async () => {
    await stopLiveTracking('Partner logged out');
    if (token) {
      try {
        await deliveryPartnerApi.logout(token);
      } catch {
        // Ignore network error during sign-out
      }
    }
    setActivePartnerToken(null);
    setToken(null);
    setPartner(null);
    setDutyStatus('off_duty');
    setActiveAttendance(null);
    setHistory([]);
    setNewOrderAlert(null);
    setFreshOrderIds({});
    setOrders([]);
    setCancellationRequests([]);
    setActiveSection('assigned');
    showToast('Signed out of Delivery Partner Panel', 'info');
  };

  const handleCheckIn = async () => {
    if (!token) return;
    setAttendanceBusy(true);
    try {
      const res = await deliveryPartnerApi.checkIn(token);
      setDutyStatus(res.dutyStatus);
      setActiveAttendance(res.attendance);
      setHistory((prev) =>
        prev.some((r) => r.id === res.attendance.id)
          ? prev
          : [res.attendance, ...prev]
      );
      setActiveSection('assigned');
      showToast('Attendance marked! You are now On Duty.', 'success');
    } catch (err) {
      if (err instanceof DeliveryApiError && err.status === 401) {
        handleSessionExpired();
      } else {
        showToast(
          err instanceof Error ? err.message : 'Could not mark attendance.',
          'error'
        );
      }
    } finally {
      setAttendanceBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!token) return;
    setAttendanceBusy(true);
    try {
      const res = await deliveryPartnerApi.checkOut(token);
      setDutyStatus(res.dutyStatus);
      setActiveAttendance(null);
      setHistory((prev) =>
        prev.map((r) => (r.id === res.attendance.id ? res.attendance : r))
      );
      showToast('Checked out successfully. You are now Off Duty.', 'info');
    } catch (err) {
      if (err instanceof DeliveryApiError && err.status === 401) {
        handleSessionExpired();
      } else {
        showToast(
          err instanceof Error ? err.message : 'Could not check out.',
          'error'
        );
      }
    } finally {
      setAttendanceBusy(false);
    }
  };

  const handleOrderAction = async (
    orderId: string,
    action: 'receive' | 'start' | 'deliver'
  ) => {
    if (!token) return;
    if (dutyStatus !== 'on_duty') {
      showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
      return;
    }
    setOrderBusyId(orderId);
    try {
      const res =
        action === 'receive'
          ? await deliveryPartnerApi.receiveOrder(token, orderId)
          : action === 'start'
            ? await deliveryPartnerApi.startOrder(token, orderId)
            : await deliveryPartnerApi.deliverOrder(token, orderId);

      setOrders((prev) =>
        prev.map((o) => (o.id === res.order.id ? res.order : o))
      );
      if (action === 'receive') {
        setActiveSection('received');
        showToast(
          `Order ${orderId} — Accepted by Delivery Partner`,
          'success'
        );
      } else if (action === 'start') {
        const startedLive = await startLiveTracking(res.order);
        showToast(
          startedLive
            ? `Delivery started for ${orderId}. Live GPS sharing is active for Admin.`
            : `Delivery started for ${orderId}. Tap "Live Navigation" to enable GPS sharing.`,
          startedLive ? 'success' : 'info'
        );
      } else {
        if (trackingOrderIdRef.current === orderId) {
          await stopLiveTracking('Order delivered');
        }
        setActiveSection('completed');
        showToast(`Order ${orderId} marked Delivered. Live tracking stopped.`, 'success');
      }
    } catch (err) {
      if (err instanceof DeliveryApiError) {
        if (err.code === 'ATTENDANCE_REQUIRED') {
          setDutyStatus('off_duty');
          setActiveAttendance(null);
          showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
          return;
        }
        if (err.status === 401) {
          handleSessionExpired();
          return;
        }
      }
      showToast(
        err instanceof Error ? err.message : 'Could not update order.',
        'error'
      );
    } finally {
      setOrderBusyId(null);
    }
  };

  const handleSubmitCancellation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !cancelOrder) return;
    if (cancelReason.trim().length < 3) {
      showToast('Please enter a cancellation reason.', 'error');
      return;
    }
    setCancelSubmitting(true);
    try {
      const res = await deliveryPartnerApi.requestOrderCancellation(
        token,
        cancelOrder.id,
        cancelReason.trim(),
        cancelRemarks.trim()
      );
      setOrders((prev) =>
        prev.map((o) => (o.id === res.order.id ? res.order : o))
      );
      setCancellationRequests((prev) => [res.request, ...prev]);
      setCancelOrder(null);
      setCancelReason('');
      setCancelRemarks('');
      setActiveSection('cancellations');
      showToast(
        'Cancellation request sent to Main Admin for approval.',
        'info'
      );
    } catch (err) {
      if (err instanceof DeliveryApiError && err.code === 'ATTENDANCE_REQUIRED') {
        setDutyStatus('off_duty');
        setActiveAttendance(null);
        setCancelOrder(null);
        showToast(ATTENDANCE_REQUIRED_MESSAGE_HI, 'error');
      } else {
        showToast(
          err instanceof Error
            ? err.message
            : 'Could not submit cancellation request.',
          'error'
        );
      }
    } finally {
      setCancelSubmitting(false);
    }
  };

  // Partition strictly into the 4 requested sections
  const buckets = useMemo(() => {
    const assigned: DeliveryPartnerOrder[] = [];
    const received: DeliveryPartnerOrder[] = [];
    const completed: DeliveryPartnerOrder[] = [];
    const pendingCancellationOrderIds = new Set(
      cancellationRequests
        .filter((r) => r.status === 'pending')
        .map((r) => r.orderId)
    );

    for (const o of orders) {
      if (o.status === 'Cancelled') continue;
      if (o.status === 'Delivered') {
        completed.push(o);
      } else if (
        o.status === 'Cancellation Requested' ||
        pendingCancellationOrderIds.has(o.id)
      ) {
        // Shown in Cancellation Requests section while awaiting Admin approval
      } else if (
        o.status === 'Accepted by Delivery Partner' ||
        o.status === 'Out for Delivery' ||
        Boolean(o.partnerAcceptedAt)
      ) {
        received.push(o);
      } else {
        assigned.push(o);
      }
    }
    return { assigned, received, completed };
  }, [orders, cancellationRequests]);

  if (!token || !partner) {
    return (
      <DeliveryPartnerLoginPage
        onAuthenticated={handleAuthenticated}
        onExitToStore={onExitToStore}
      />
    );
  }

  const isOnDuty = dutyStatus === 'on_duty';
  const liveMs = nowMs + clockOffsetMs;
  const pendingCxlCount = cancellationRequests.filter(
    (r) => r.status === 'pending'
  ).length;

  const renderOrderCard = (
    order: DeliveryPartnerOrder,
    mode: 'assigned' | 'received' | 'completed'
  ) => {
    const busy = orderBusyId === order.id;
    const gpsBusy = gpsBusyOrderId === order.id;
    const isOut = order.status === 'Out for Delivery';
    const isCompleted = mode === 'completed';
    const isLiveHere = trackingOrderId === order.id;
    const destAddress = [order.street, order.areaMohalla, order.city]
      .filter(Boolean)
      .join(', ');
    const mapsUrl =
      getSafeGoogleMapsUrl(
        readyNavLink?.orderId === order.id ? readyNavLink.url : undefined
      ) ??
      buildGoogleMapsTurnByTurnUrl({
        destinationLat: order.gpsLat,
        destinationLng: order.gpsLng,
        destinationAddress: destAddress,
        originLat: currentGps?.lat,
        originLng: currentGps?.lng,
        navigate: true,
      }) ??
      getSafeGoogleMapsUrl(order.googleMapsUrl);
    const hasGps = isValidCoordinatePair(order.gpsLat, order.gpsLng);
    const historyOpen = expandedHistoryId === order.id;

    return (
      <article
        key={order.id}
        className="rounded-3xl bg-white border border-[#D8EADF] p-4 sm:p-5 space-y-3.5 shadow-xs"
      >
        {/* Header: Order ID + Status + Total Amount & Payment Method */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[17px] font-bold text-[#132219] tabular-nums">
                {order.id}
              </span>
              {freshOrderIds[order.id] && (
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#157A45] text-white">
                  NEW
                </span>
              )}
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${
                  isCompleted
                    ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#CBE5D6]'
                    : isOut
                      ? 'bg-[#157A45] text-white border-[#157A45]'
                      : order.status === 'Accepted by Delivery Partner'
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                        : 'bg-[#FFF8EB] text-[#8A560E] border-[#F2DFB6]'
                }`}
              >
                {order.status}
              </span>
            </div>
            {order.assignedAt && (
              <div className="text-[11px] text-[#66736C] tabular-nums">
                Assigned: {formatISTDateTime(order.assignedAt)}
              </div>
            )}
            <div className="text-[14px] font-bold text-[#132219]">
              {order.customerName}
            </div>
            <a
              href={`tel:${order.customerPhone.replace(/[^0-9+]/g, '')}`}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#157A45] hover:underline"
            >
              <Phone className="h-3.5 w-3.5" />
              {order.customerPhone}
            </a>
          </div>
          <div className="text-right tabular-nums shrink-0">
            <div className="font-display text-[20px] font-bold text-[#157A45]">
              {formatRupees(order.total)}
            </div>
            <div className="text-[11.5px] font-semibold text-[#526058]">
              {formatPaymentLabel(order.paymentMethod)}
            </div>
            <div className="text-[11px] text-[#738079]">
              {formatWeightKg(order.totalWeightKg)}
            </div>
          </div>
        </div>

        {/* Customer Location & My Current Location */}
        <div className="rounded-2xl bg-[#F4F9F6] border border-[#E4EDE7] p-3.5 text-[12.5px] space-y-2.5">
          <div className="flex items-start gap-2 text-[#132219]">
            <MapPin className="h-4 w-4 text-[#157A45] shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold flex flex-wrap items-center gap-1.5">
                <span>Customer Location</span>
                <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-white border border-[#DCEAE1] text-[#0F5C33]">
                  {hasGps ? 'Confirmed Checkout Pin' : 'Address Only'}
                </span>
              </div>
              <div className="text-[#435249] leading-relaxed">{destAddress}</div>
              <div className="text-[11.5px] text-[#526058] tabular-nums">
                {hasGps ? (
                  <>
                    Coordinates: <strong>{order.gpsLat?.toFixed(6)}, {order.gpsLng?.toFixed(6)}</strong>
                  </>
                ) : (
                  'No GPS pin saved at checkout — Google Maps uses the street address.'
                )}
              </div>
            </div>
          </div>
          {order.deliveryInstructions && (
            <div className="text-[12px] text-[#526058] pl-6 italic">
              Instructions: {order.deliveryInstructions}
            </div>
          )}

          {!isCompleted && (
            <div className="pt-2 border-t border-[#DCEAE1] space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Crosshair className="h-4 w-4 text-[#1D4ED8] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-[#132219] flex flex-wrap items-center gap-1.5">
                      <span>My Current Location</span>
                      {isLiveHere && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-[#E9F4EE] text-[#0F5C33] border border-[#CBE5D6]">
                          <Radio className="h-3 w-3 animate-pulse" />
                          Live to Admin
                        </span>
                      )}
                    </div>
                    {currentGps ? (
                      <div className="text-[11.5px] text-[#435249] tabular-nums">
                        {currentGps.lat.toFixed(6)}, {currentGps.lng.toFixed(6)}
                        {currentGps.accuracyMeters > 0
                          ? ` · ±${currentGps.accuracyMeters}m`
                          : ''}
                        {typeof currentGps.speedKmh === 'number'
                          ? ` · ${currentGps.speedKmh} km/h`
                          : ''}
                      </div>
                    ) : (
                      <div className="text-[11.5px] text-[#66736C]">
                        GPS is read only when you navigate or start active delivery.
                      </div>
                    )}
                    {isLiveHere && lastSyncedAt && (
                      <div className="text-[11px] text-[#0F5C33] tabular-nums">
                        Last shared with Admin: {formatISTDateTime(lastSyncedAt)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {gpsError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3 py-2.5 text-[11.5px] text-[#912018] space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D92D20]" />
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-[#B42318]">
                        {getGpsErrorGuidance(gpsErrorCode || 'permission_denied').titleEn}
                      </div>
                      <div className="text-[11px] font-medium text-[#7A271A]">
                        {getGpsErrorGuidance(gpsErrorCode || 'permission_denied').titleHi}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    {getGpsErrorGuidance(gpsErrorCode || 'permission_denied').canRetry && (
                      <button
                        type="button"
                        disabled={gpsBusy}
                        onClick={() =>
                          void executeLocationAction(
                            order,
                            isOut ? 'live_navigate' : 'navigate'
                          )
                        }
                        className="h-8 px-3 rounded-lg bg-[#D92D20] text-white text-[11.5px] font-bold hover:bg-[#B42318] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`h-3 w-3 ${gpsBusy ? 'animate-spin' : ''}`} />
                        Retry Location Permission
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setPermModal({
                          open: true,
                          mode: 'error',
                          intent: isOut ? 'live_navigate' : 'navigate',
                          order,
                          errorCode: gpsErrorCode || 'permission_denied',
                        })
                      }
                      className="h-8 px-2.5 rounded-lg bg-white border border-[#FECDCA] text-[#912018] text-[11.5px] font-semibold hover:bg-[#FEE4E2] cursor-pointer"
                    >
                      How to Enable (Chrome / Android)
                    </button>
                  </div>
                </div>
              )}
              {isLiveHere && syncNetworkError && (
                <div className="rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] px-3 py-2 text-[11.5px] text-[#8A560E] flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{syncNetworkError}</span>
                </div>
              )}
              {!currentGps && !gpsError && gpsPermissionState === 'denied' && (
                <div className="text-[11px] font-semibold text-[#B42318]">
                  Location permission is blocked. Tap “Navigate to Customer” to view Chrome/Android instructions.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={() => void beginLocationAction(order, 'navigate')}
                  className="h-10 px-3 rounded-xl bg-white border border-[#157A45]/40 text-[#0F5C33] text-[12px] font-bold hover:bg-[#E9F4EE] disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {gpsBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Navigation className="h-3.5 w-3.5" />
                  )}
                  Navigate to Customer
                </button>
                {isLiveHere ? (
                  <button
                    type="button"
                    onClick={() => void stopLiveTracking('Stopped manually by partner')}
                    className="h-10 px-3 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318] text-[12px] font-bold hover:bg-[#FEE4E2] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop Live Navigation
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={gpsBusy || !isOut}
                    onClick={() => void beginLocationAction(order, 'live_navigate')}
                    title={
                      isOut
                        ? 'Share live GPS with Admin and open Google Maps turn-by-turn'
                        : 'Tap Start Delivery first to activate live GPS tracking'
                    }
                    className="h-10 px-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-[12px] font-bold hover:bg-[#DBEAFE] disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Live Navigation
                  </button>
                )}
              </div>
              {readyNavLink?.orderId === order.id && mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#157A45] hover:underline"
                >
                  If Google Maps didn’t open, tap here
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Ordered Vegetables */}
        <div className="rounded-2xl border border-[#E4EDE7] bg-[#FCFCFA] p-3 space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#526058]">
            Ordered Vegetables ({order.items.length})
          </div>
          <ul className="divide-y divide-[#EDF3EF] text-[12.5px]">
            {order.items.map((item, idx) => (
              <li
                key={`${order.id}-${item.productId}-${idx}`}
                className="py-1.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-[#132219]">
                    {item.name}
                  </span>
                  {item.hindiName && (
                    <span className="text-[#526058]"> ({item.hindiName})</span>
                  )}
                  <span className="text-[#66736C]">
                    {' '}
                    · {item.variantLabel} × {item.quantity}
                  </span>
                </div>
                <span className="font-semibold text-[#132219] tabular-nums shrink-0">
                  {formatRupees(item.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Slot & Timestamps */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#526058] tabular-nums">
          <span>Slot: {order.estimatedDeliveryText}</span>
          {order.deliveredAt ? (
            <span className="font-semibold text-[#0F5C33]">
              Delivered: {formatISTDateTime(order.deliveredAt)}
            </span>
          ) : order.partnerStartedAt ? (
            <span>Started: {formatISTDateTime(order.partnerStartedAt)}</span>
          ) : order.partnerAcceptedAt ? (
            <span>Received: {formatISTDateTime(order.partnerAcceptedAt)}</span>
          ) : order.assignedAt ? (
            <span>Assigned: {formatISTDateTime(order.assignedAt)}</span>
          ) : null}
        </div>

        {/* Workflow Actions */}
        {mode === 'assigned' && (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleOrderAction(order.id, 'receive')}
              className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Receive Order
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCancelOrder(order);
                setCancelReason('');
                setCancelRemarks('');
              }}
              className="w-full h-10 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] text-[12.5px] font-bold hover:bg-[#FEE4E2] disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5" />
              Request Cancellation
            </button>
          </div>
        )}

        {mode === 'received' && (
          <div className="space-y-2 pt-1">
            {isOut ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleOrderAction(order.id, 'deliver')}
                  className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14.5px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <PackageCheck className="h-4 w-4" />
                  )}
                  Mark Delivered
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={busy || gpsBusy}
                  onClick={() => void beginLocationAction(order, 'start_delivery')}
                  className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  {busy || gpsBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Truck className="h-4 w-4" />
                  )}
                  Start Delivery
                </button>
                <p className="text-[11px] text-[#526058] text-center">
                  Starting delivery asks for GPS permission to share your live location with Admin until you mark Delivered.
                </p>
              </div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCancelOrder(order);
                setCancelReason('');
                setCancelRemarks('');
              }}
              className="w-full h-10 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] text-[12.5px] font-bold hover:bg-[#FEE4E2] disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5" />
              Request Cancellation
            </button>
          </div>
        )}

        {/* Collapsible Timestamped Order History */}
        {order.deliveryHistory && order.deliveryHistory.length > 0 && (
          <div className="pt-2 border-t border-[#E4EDE7]">
            <button
              type="button"
              onClick={() => setExpandedHistoryId(historyOpen ? null : order.id)}
              className="w-full flex items-center justify-between text-[12px] font-semibold text-[#435249] hover:text-[#157A45] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" />
                Order History ({order.deliveryHistory.length})
              </span>
              {historyOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {historyOpen && (
              <ol className="mt-2 space-y-1.5 pl-3 border-l-2 border-[#CBE5D6] text-[11.5px]">
                {[...order.deliveryHistory].reverse().map((ev, i) => (
                  <li key={`${ev.at}-${i}`} className="space-y-0.5">
                    <div className="font-semibold text-[#132219]">
                      {ev.action}
                    </div>
                    <div className="text-[#526058] tabular-nums">
                      {formatISTDateTime(ev.at)} · {ev.actor}
                    </div>
                    {ev.note && (
                      <div className="text-[#66736C] italic">{ev.note}</div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#F4F9F6] text-[#132219] pb-20">
      {/* Clean Green-and-White Top Bar */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white border-b border-[#D8EADF] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <VegifyLogo />
          <div className="hidden sm:block border-l border-[#D8EADF] pl-2.5 min-w-0">
            <div className="text-[12px] font-bold text-[#132219] truncate">
              {partner.fullName}
            </div>
            <div className="text-[10.5px] font-mono text-[#157A45]">
              {partner.partnerId}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={attendanceBusy}
            onClick={isOnDuty ? handleCheckOut : handleCheckIn}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
              isOnDuty
                ? 'bg-[#E9F4EE] text-[#0F5C33] border border-[#CBE5D6] hover:bg-[#DCEEE3]'
                : 'bg-[#FFF8EB] text-[#8A560E] border border-[#F5C97B] hover:bg-[#FEF0D1]'
            }`}
            title={isOnDuty ? 'Tap to Check Out' : 'Tap to Mark Attendance'}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isOnDuty ? 'bg-[#157A45]' : 'bg-[#D97706]'
              }`}
            />
            {isOnDuty ? 'On Duty · Out' : 'Off Duty · In'}
          </button>
          <button
            type="button"
            disabled={loadingData}
            onClick={() => syncAll(token, false)}
            aria-label="Refresh"
            className="h-9 w-9 rounded-xl border border-[#D8EADF] bg-white text-[#435249] hover:text-[#157A45] flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loadingData ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 h-9 px-3 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] text-[12px] font-bold hover:bg-[#FEE4E2] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-5 space-y-4">
        {/* Compact Partner Identity Strip on Mobile */}
        <div className="sm:hidden flex items-center justify-between text-[12.5px] px-1">
          <span className="font-bold text-[#132219]">{partner.fullName}</span>
          <span className="font-mono font-semibold text-[#157A45]">
            {partner.partnerId}
          </span>
        </div>

        {/* Instant Real-Time New Order Assigned Alert Banner */}
        {newOrderAlert && (
          <div
            role="status"
            aria-live="assertive"
            className="rounded-2xl bg-[#E9F4EE] border-2 border-[#157A45] p-3.5 shadow-sm flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#157A45] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Bell className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13.5px] font-extrabold text-[#0F5C33]">
                  {newOrderAlert.isReassign
                    ? 'Order Reassigned to You!'
                    : 'New Order Assigned!'}
                </div>
                <div className="text-[12.5px] font-bold text-[#132219] tabular-nums">
                  {newOrderAlert.orderId} · {newOrderAlert.customerName} ·{' '}
                  {formatRupees(newOrderAlert.total)}
                </div>
                {newOrderAlert.area && (
                  <div className="text-[11.5px] text-[#435249] truncate">
                    {newOrderAlert.area}
                  </div>
                )}
                {!isOnDuty && (
                  <div className="text-[11.5px] font-semibold text-[#B45309] pt-0.5">
                    {ATTENDANCE_REQUIRED_MESSAGE_HI}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isOnDuty && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('assigned');
                    setNewOrderAlert(null);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#157A45] text-white text-[11.5px] font-bold hover:bg-[#0F5C33] cursor-pointer"
                >
                  View
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss new order alert"
                onClick={() => setNewOrderAlert(null)}
                className="h-8 w-8 rounded-lg bg-white border border-[#CBE5D6] text-[#435249] hover:text-[#132219] flex items-center justify-center cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* MANDATORY ATTENDANCE GATE: Cannot view/accept/start deliveries until On Duty */}
        {!isOnDuty ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="rounded-2xl bg-[#FFF8EB] border border-[#F5C97B] px-4 py-3.5 flex items-start gap-3 text-[#7C4A03]"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#D97706]" />
              <div className="space-y-0.5">
                <div className="text-[15px] font-bold">
                  {ATTENDANCE_REQUIRED_MESSAGE_HI}
                </div>
                <p className="text-[12.5px] text-[#8A560E]">
                  Please mark your attendance to access Assigned Orders, Received
                  Orders, Completed Orders, and Cancellation Requests.
                </p>
              </div>
            </div>

            <section className="rounded-3xl bg-white border border-[#D8EADF] shadow-sm p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#526058]">
                    Attendance Dashboard
                  </div>
                  <div className="font-display text-[22px] font-bold text-[#132219] tabular-nums">
                    {formatISTTimeLive(liveMs)}
                  </div>
                  <div className="text-[13px] text-[#526058]">
                    {formatISTDateLive(liveMs)}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-bold border bg-[#FFF8EB] text-[#8A560E] border-[#F5C97B]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
                  Off Duty
                </span>
              </div>

              <button
                type="button"
                disabled={attendanceBusy}
                onClick={handleCheckIn}
                className="w-full h-13 rounded-2xl bg-[#157A45] text-white text-[15px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-sm shadow-[#157A45]/25"
              >
                {attendanceBusy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <LogIn className="h-5 w-5" />
                )}
                Mark Attendance / Check In
              </button>
            </section>

            <section className="rounded-3xl bg-white border border-[#D8EADF] p-5 space-y-3">
              <div className="flex items-center gap-2 font-display text-[15px] font-bold text-[#132219]">
                <History className="h-4 w-4 text-[#157A45]" />
                Recent Attendance History
              </div>
              {history.length === 0 ? (
                <div className="text-[13px] text-[#526058] py-4 text-center">
                  No attendance entries yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {history.slice(0, 6).map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-2xl border border-[#E4EDE7] bg-[#FCFCFA] px-3.5 py-2.5 text-[12px] flex items-center justify-between gap-2 tabular-nums"
                    >
                      <div>
                        <div className="font-bold text-[#132219]">
                          {rec.dateKey}
                        </div>
                        <div className="text-[#526058]">
                          In: {formatISTDateTime(rec.checkInAt)}
                        </div>
                      </div>
                      <span className="font-semibold text-[#475569]">
                        {formatDuration(rec.durationMinutes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* ON DUTY: Display ONLY the 4 required sections */
          <div className="space-y-4">
            {/* Minimal On-Duty Bar */}
            {activeAttendance && (
              <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#0F5C33] tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className="h-4 w-4" />
                  On Duty since {formatISTDateTime(activeAttendance.checkInAt)}
                </span>
                <span className="font-bold">{formatISTTimeLive(liveMs)}</span>
              </div>
            )}

            {/* Section 1: Assigned Orders */}
            {activeSection === 'assigned' && (
              <section className="space-y-3">
                <h1 className="font-display text-[19px] font-bold text-[#132219]">
                  Assigned Orders ({buckets.assigned.length})
                </h1>
                {buckets.assigned.length === 0 ? (
                  <div className="rounded-3xl bg-white border border-[#D8EADF] p-10 text-center space-y-2">
                    <Inbox className="h-8 w-8 text-[#157A45] mx-auto" />
                    <div className="font-display text-[16px] font-bold text-[#132219]">
                      No new assigned orders
                    </div>
                    <p className="text-[13px] text-[#526058]">
                      Orders assigned by Main Admin will appear here for you to receive.
                    </p>
                  </div>
                ) : (
                  buckets.assigned.map((order) =>
                    renderOrderCard(order, 'assigned')
                  )
                )}
              </section>
            )}

            {/* Section 2: Received Orders */}
            {activeSection === 'received' && (
              <section className="space-y-3">
                <h1 className="font-display text-[19px] font-bold text-[#132219]">
                  Received Orders ({buckets.received.length})
                </h1>
                {buckets.received.length === 0 ? (
                  <div className="rounded-3xl bg-white border border-[#D8EADF] p-10 text-center space-y-2">
                    <Truck className="h-8 w-8 text-[#157A45] mx-auto" />
                    <div className="font-display text-[16px] font-bold text-[#132219]">
                      No received orders in progress
                    </div>
                    <p className="text-[13px] text-[#526058]">
                      Tap &ldquo;Receive Order&rdquo; on an assigned order to start delivery.
                    </p>
                  </div>
                ) : (
                  buckets.received.map((order) =>
                    renderOrderCard(order, 'received')
                  )
                )}
              </section>
            )}

            {/* Section 3: Completed Orders */}
            {activeSection === 'completed' && (
              <section className="space-y-3">
                <h1 className="font-display text-[19px] font-bold text-[#132219]">
                  Completed Orders ({buckets.completed.length})
                </h1>
                {buckets.completed.length === 0 ? (
                  <div className="rounded-3xl bg-white border border-[#D8EADF] p-10 text-center space-y-2">
                    <PackageCheck className="h-8 w-8 text-[#157A45] mx-auto" />
                    <div className="font-display text-[16px] font-bold text-[#132219]">
                      No completed deliveries yet
                    </div>
                    <p className="text-[13px] text-[#526058]">
                      Orders you mark as Delivered will appear here with timestamps.
                    </p>
                  </div>
                ) : (
                  buckets.completed.map((order) =>
                    renderOrderCard(order, 'completed')
                  )
                )}
              </section>
            )}

            {/* Section 4: Cancellation Requests */}
            {activeSection === 'cancellations' && (
              <section className="space-y-3">
                <h1 className="font-display text-[19px] font-bold text-[#132219]">
                  Cancellation Requests ({cancellationRequests.length})
                </h1>
                {cancellationRequests.length === 0 ? (
                  <div className="rounded-3xl bg-white border border-[#D8EADF] p-10 text-center space-y-2">
                    <Ban className="h-8 w-8 text-[#157A45] mx-auto" />
                    <div className="font-display text-[16px] font-bold text-[#132219]">
                      No cancellation requests submitted
                    </div>
                    <p className="text-[13px] text-[#526058]">
                      Partners cannot cancel orders directly. Requests sent from an order card await Main Admin approval.
                    </p>
                  </div>
                ) : (
                  cancellationRequests.map((req) => (
                    <article
                      key={req.id}
                      className="rounded-3xl bg-white border border-[#D8EADF] p-4 sm:p-5 space-y-2.5 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-[16px] font-bold text-[#132219] tabular-nums">
                            {req.orderId}
                          </div>
                          <div className="text-[13px] text-[#526058]">
                            {req.customerName} · {formatRupees(req.orderAmount)}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wide px-2.5 py-1 rounded-lg border ${
                            req.status === 'approved'
                              ? 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]'
                              : req.status === 'rejected'
                                ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#CBE5D6]'
                                : 'bg-[#FFF8EB] text-[#8A560E] border-[#F5C97B]'
                          }`}
                        >
                          {req.status === 'pending'
                            ? 'Pending Admin'
                            : req.status === 'approved'
                              ? 'Approved'
                              : 'Rejected'}
                        </span>
                      </div>
                      <div className="rounded-2xl bg-[#F4F9F6] border border-[#E4EDE7] p-3 text-[12.5px] space-y-1">
                        <div>
                          <span className="font-semibold text-[#132219]">
                            Reason:
                          </span>{' '}
                          <span className="text-[#435249]">{req.reason}</span>
                        </div>
                        {req.customerRemarks && (
                          <div>
                            <span className="font-semibold text-[#132219]">
                              Remarks:
                            </span>{' '}
                            <span className="text-[#435249]">
                              {req.customerRemarks}
                            </span>
                          </div>
                        )}
                        {req.adminRemark && (
                          <div className="pt-1 border-t border-[#DCEAE1]">
                            <span className="font-semibold text-[#157A45]">
                              Admin Remark:
                            </span>{' '}
                            <span className="text-[#132219]">
                              {req.adminRemark}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#66736C] tabular-nums">
                        <span>Requested: {formatISTDateTime(req.requestedAt)}</span>
                        {req.decidedAt && (
                          <span>Decided: {formatISTDateTime(req.decidedAt)}</span>
                        )}
                      </div>
                    </article>
                  ))
                )}
              </section>
            )}
          </div>
        )}
      </main>

      {/* Request Cancellation Modal (never cancels order directly!) */}
      {cancelOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#132219]/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => !cancelSubmitting && setCancelOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#D8EADF] shadow-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-[18px] font-bold text-[#132219]">
                  Request Cancellation
                </h2>
                <p className="text-[12.5px] text-[#526058]">
                  Order <strong className="tabular-nums">{cancelOrder.id}</strong> · Only Main Admin can approve or reject.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelOrder(null)}
                className="h-8 w-8 rounded-lg bg-[#F4F9F6] text-[#526058] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCancellation} className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PARTNER_CANCEL_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setCancelReason(r)}
                    className={`px-2.5 py-1 rounded-lg border text-[11.5px] font-medium cursor-pointer ${
                      cancelReason === r
                        ? 'bg-[#157A45] text-white border-[#157A45]'
                        : 'bg-[#F4F9F6] text-[#435249] border-[#D8EADF] hover:border-[#157A45]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#2C3A32] mb-1">
                  Cancellation Reason *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={300}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Describe why cancellation is needed"
                  className="w-full h-11 rounded-xl border border-[#CBE5D6] px-3.5 text-[13.5px] focus:border-[#157A45] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#2C3A32] mb-1">
                  Additional Remarks (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={cancelRemarks}
                  onChange={(e) => setCancelRemarks(e.target.value)}
                  placeholder="Add helpful context for Main Admin..."
                  className="w-full rounded-xl border border-[#CBE5D6] px-3.5 py-2.5 text-[13.5px] focus:border-[#157A45] focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={cancelSubmitting}
                  onClick={() => setCancelOrder(null)}
                  className="flex-1 h-11 rounded-xl border border-[#D8EADF] bg-white text-[#435249] text-[13px] font-bold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={cancelSubmitting}
                  className="flex-1 h-11 rounded-xl bg-[#B42318] text-white text-[13px] font-bold hover:bg-[#912018] disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {cancelSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Send to Admin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ONLY the 4 Required Sections in Bottom Nav when On Duty */}
      {isOnDuty && (
        <nav
          aria-label="Delivery partner sections"
          className="fixed bottom-0 inset-x-0 z-30 h-16 bg-white border-t border-[#D8EADF] grid grid-cols-4 px-1"
        >
          {(
            [
              {
                id: 'assigned',
                label: 'Assigned Orders',
                short: 'Assigned',
                icon: <Package className="h-4 w-4" />,
                count: buckets.assigned.length,
              },
              {
                id: 'received',
                label: 'Received Orders',
                short: 'Received',
                icon: <Truck className="h-4 w-4" />,
                count: buckets.received.length,
              },
              {
                id: 'completed',
                label: 'Completed Orders',
                short: 'Completed',
                icon: <PackageCheck className="h-4 w-4" />,
                count: buckets.completed.length,
              },
              {
                id: 'cancellations',
                label: 'Cancellation Requests',
                short: 'Cancel Req',
                icon: <Ban className="h-4 w-4" />,
                count: pendingCxlCount,
              },
            ] as const
          ).map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-label={tab.label}
                onClick={() => setActiveSection(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-bold transition-colors cursor-pointer ${
                  active ? 'text-[#157A45]' : 'text-[#526058]'
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center px-3 py-1 rounded-xl ${
                    active ? 'bg-[#E9F4EE]' : ''
                  }`}
                >
                  {tab.icon}
                </span>
                <span className="truncate max-w-full px-1">{tab.short}</span>
                {tab.count > 0 && (
                  <span className="absolute top-1.5 right-3 min-w-[16px] h-4 rounded-full bg-[#157A45] text-white px-1 text-[9.5px] font-bold flex items-center justify-center tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* GPS Pre-Permission Explanation & Bilingual Error Recovery Modal */}
      <LocationPermissionModal
        open={permModal.open}
        mode={permModal.mode}
        intent={permModal.intent}
        errorCode={permModal.errorCode}
        busy={Boolean(permModal.order && gpsBusyOrderId === permModal.order.id)}
        fallbackMapsUrl={
          permModal.order
            ? buildGoogleMapsTurnByTurnUrl({
                destinationLat: permModal.order.gpsLat,
                destinationLng: permModal.order.gpsLng,
                destinationAddress: [
                  permModal.order.street,
                  permModal.order.areaMohalla,
                  permModal.order.city,
                ]
                  .filter(Boolean)
                  .join(', '),
                navigate: true,
              })
            : null
        }
        onAllowOrRetry={() => {
          if (permModal.order) {
            void executeLocationAction(permModal.order, permModal.intent);
          }
        }}
        onStartWithoutGps={
          permModal.intent === 'start_delivery' && permModal.order
            ? () => void handleStartDeliveryWithoutGps(permModal.order!)
            : undefined
        }
        onClose={() => setPermModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
