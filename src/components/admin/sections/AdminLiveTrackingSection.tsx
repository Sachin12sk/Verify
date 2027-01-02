import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bike,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Phone,
  Radio,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { deliveryPartnerApi } from '../../../services/deliveryPartnerApi';
import { formatISTDateTime } from '../../../services/deliverySchedule';
import { mirrorDeliveryTrackingToFirestore } from '../../../services/deliveryTrackingFirestore';
import {
  getSafeGoogleMapsUrl,
  isValidCoordinatePair,
} from '../../../services/geolocationService';
import { LiveDeliveryTrackingEntry } from '../../../types/deliveryPartner';

const MAPS_API_KEY = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
const DEFAULT_CENTER = { lat: 26.8467, lng: 80.9462 };
const POLL_INTERVAL_MS = 10000;

interface AdminLiveTrackingSectionProps {
  adminToken: string;
}

const TrackingRouteLines: React.FC<{
  entries: LiveDeliveryTrackingEntry[];
  selectedOrderId: string | null;
}> = ({ entries, selectedOrderId }) => {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const mapsLib = useMapsLibrary('maps');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const fittedOnceRef = useRef(false);

  const key = useMemo(
    () =>
      entries
        .map(
          (e) =>
            `${e.orderId}:${e.partnerLat ?? ''},${e.partnerLng ?? ''}:${e.customerLat ?? ''},${e.customerLng ?? ''}`
        )
        .join('|'),
    [entries]
  );

  useEffect(() => {
    if (!map || !coreLib || !mapsLib) return;

    // Clear previous lines
    for (const line of polylinesRef.current) {
      line.setMap(null);
    }
    polylinesRef.current = [];

    const bounds = new coreLib.LatLngBounds();
    let hasPoint = false;

    for (const entry of entries) {
      const hasPartner = isValidCoordinatePair(entry.partnerLat, entry.partnerLng);
      const hasCustomer = isValidCoordinatePair(entry.customerLat, entry.customerLng);
      if (hasPartner) {
        bounds.extend({ lat: entry.partnerLat!, lng: entry.partnerLng! });
        hasPoint = true;
      }
      if (hasCustomer) {
        bounds.extend({ lat: entry.customerLat!, lng: entry.customerLng! });
        hasPoint = true;
      }
      if (hasPartner && hasCustomer) {
        const isSelected = selectedOrderId === entry.orderId;
        const line = new mapsLib.Polyline({
          path: [
            { lat: entry.partnerLat!, lng: entry.partnerLng! },
            { lat: entry.customerLat!, lng: entry.customerLng! },
          ],
          geodesic: true,
          strokeColor: isSelected ? '#157A45' : '#1D4ED8',
          strokeOpacity: isSelected ? 0.9 : 0.55,
          strokeWeight: isSelected ? 4 : 2.5,
          map,
        });
        polylinesRef.current.push(line);
      }
    }

    if (hasPoint && !fittedOnceRef.current) {
      fittedOnceRef.current = true;
      map.fitBounds(bounds, 56);
    }

    return () => {
      for (const line of polylinesRef.current) {
        line.setMap(null);
      }
      polylinesRef.current = [];
    };
  }, [map, coreLib, mapsLib, key, selectedOrderId, entries]);

  useEffect(() => {
    if (!map || !selectedOrderId) return;
    const target = entries.find((e) => e.orderId === selectedOrderId);
    if (!target) return;
    if (isValidCoordinatePair(target.partnerLat, target.partnerLng)) {
      map.panTo({ lat: target.partnerLat!, lng: target.partnerLng! });
    } else if (isValidCoordinatePair(target.customerLat, target.customerLng)) {
      map.panTo({ lat: target.customerLat!, lng: target.customerLng! });
    }
  }, [map, selectedOrderId, entries]);

  return null;
};

function getFreshnessLabel(lastLocationAtMs?: number): {
  label: string;
  className: string;
} {
  if (!lastLocationAtMs) {
    return {
      label: 'Awaiting GPS Fix',
      className: 'bg-[#FFF8EB] text-[#8A560E] border-[#F2DFB6]',
    };
  }
  const ageSec = Math.max(0, Math.round((Date.now() - lastLocationAtMs) / 1000));
  if (ageSec <= 60) {
    return {
      label: `Live (${ageSec}s ago)`,
      className: 'bg-[#E9F4EE] text-[#0F5C33] border-[#CBE5D6]',
    };
  }
  const ageMin = Math.round(ageSec / 60);
  if (ageMin <= 5) {
    return {
      label: `${ageMin}m ago`,
      className: 'bg-[#FFF8EB] text-[#8A560E] border-[#F2DFB6]',
    };
  }
  return {
    label: `Stale (${ageMin}m ago)`,
    className: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]',
  };
}

export const AdminLiveTrackingSection: React.FC<AdminLiveTrackingSectionProps> = ({
  adminToken,
}) => {
  const { showToast } = useStore();
  const [active, setActive] = useState<LiveDeliveryTrackingEntry[]>([]);
  const [recentStopped, setRecentStopped] = useState<LiveDeliveryTrackingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [infoMarkerKey, setInfoMarkerKey] = useState<string | null>(null);

  const loadTracking = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await deliveryPartnerApi.adminGetLiveTracking(adminToken);
        setActive(res.active);
        setRecentStopped(res.recentStopped);
        setError(null);

        // Non-blocking verified-Admin Firestore mirror (deduplicated internally)
        for (const entry of [...res.active, ...res.recentStopped.slice(0, 5)]) {
          if (isValidCoordinatePair(entry.partnerLat, entry.partnerLng)) {
            void mirrorDeliveryTrackingToFirestore(entry);
          }
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to fetch live delivery tracking.';
        setError(msg);
        if (!silent) showToast(msg, 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminToken, showToast]
  );

  useEffect(() => {
    void loadTracking(false);
  }, [loadTracking]);

  // Poll every 10s ONLY while this Live Tracking view is mounted and tab is visible
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadTracking(true);
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [loadTracking]);

  const initialCenter = useMemo(() => {
    for (const e of active) {
      if (isValidCoordinatePair(e.partnerLat, e.partnerLng)) {
        return { lat: e.partnerLat!, lng: e.partnerLng! };
      }
      if (isValidCoordinatePair(e.customerLat, e.customerLng)) {
        return { lat: e.customerLat!, lng: e.customerLng! };
      }
    }
    return DEFAULT_CENTER;
  }, [active]);

  const activeInfoEntry = useMemo(() => {
    if (!infoMarkerKey) return null;
    const [kind, orderId] = infoMarkerKey.split(':');
    const entry = active.find((e) => e.orderId === orderId);
    if (!entry) return null;
    return { kind, entry };
  }, [infoMarkerKey, active]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-[#157A45]" />
            <h2 className="font-display text-[19px] font-bold text-[#132219]">
              Live Delivery Tracking
            </h2>
            <span className="rounded-lg bg-[#E9F4EE] text-[#0F5C33] border border-[#CBE5D6] px-2 py-0.5 text-[11px] font-bold tabular-nums">
              {active.length} Active
            </span>
          </div>
          <p className="text-[13px] text-[#526058]">
            Monitor active Out for Delivery partners on Google Maps in real time.
            Tracking runs strictly during active deliveries and stops automatically on Delivered or Cancelled.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadTracking(false)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[13px] font-semibold text-[#132219] hover:bg-[#EAE6D8] cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-[13px] text-[#B42318] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Interactive Google Map + Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#EFECE2] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#526058]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F5C33]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#157A45]" />
                Delivery Partner (Live)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#B42318]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D92D20]" />
                Customer Destination
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#157A45]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin-only private stream
            </span>
          </div>

          {!MAPS_API_KEY ? (
            <div className="h-[460px] flex flex-col items-center justify-center p-6 text-center space-y-2 bg-[#F5F3EB]/60">
              <MapPin className="h-8 w-8 text-[#8A560E]" />
              <div className="font-bold text-[#132219]">
                Google Maps API Key Not Configured
              </div>
              <p className="text-[12.5px] text-[#526058] max-w-md">
                Configure <code>VITE_GOOGLE_MAPS_API_KEY</code> to display the live interactive map. Active partner coordinates and direct Google Maps links remain available in the panel on the right.
              </p>
            </div>
          ) : (
            <div
              data-allow-pinch-zoom="true"
              className="h-[460px] w-full relative"
            >
              <APIProvider apiKey={MAPS_API_KEY} region="IN" language="en">
                <GoogleMap
                  defaultCenter={initialCenter}
                  defaultZoom={12}
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  gestureHandling="greedy"
                  className="w-full h-full"
                >
                  <TrackingRouteLines
                    entries={active}
                    selectedOrderId={selectedOrderId}
                  />

                  {active.map((entry) => {
                    const hasPartner = isValidCoordinatePair(
                      entry.partnerLat,
                      entry.partnerLng
                    );
                    const hasCustomer = isValidCoordinatePair(
                      entry.customerLat,
                      entry.customerLng
                    );
                    return (
                      <React.Fragment key={entry.orderId}>
                        {hasPartner && (
                          <AdvancedMarker
                            position={{
                              lat: entry.partnerLat!,
                              lng: entry.partnerLng!,
                            }}
                            title={`${entry.partnerName} (${entry.partnerId}) — ${entry.orderId}`}
                            onClick={() => {
                              setSelectedOrderId(entry.orderId);
                              setInfoMarkerKey(`partner:${entry.orderId}`);
                            }}
                          >
                            <Pin
                              background="#157A45"
                              borderColor="#0F5C33"
                              glyphColor="#FFFFFF"
                              glyphText={entry.partnerId.slice(0, 2)}
                            />
                          </AdvancedMarker>
                        )}
                        {hasCustomer && (
                          <AdvancedMarker
                            position={{
                              lat: entry.customerLat!,
                              lng: entry.customerLng!,
                            }}
                            title={`Destination: ${entry.customerName} (${entry.orderId})`}
                            onClick={() => {
                              setSelectedOrderId(entry.orderId);
                              setInfoMarkerKey(`customer:${entry.orderId}`);
                            }}
                          >
                            <Pin
                              background="#D92D20"
                              borderColor="#912018"
                              glyphColor="#FFFFFF"
                              glyphText="C"
                            />
                          </AdvancedMarker>
                        )}
                      </React.Fragment>
                    );
                  })}

                  {activeInfoEntry &&
                    ((activeInfoEntry.kind === 'partner' &&
                      isValidCoordinatePair(
                        activeInfoEntry.entry.partnerLat,
                        activeInfoEntry.entry.partnerLng
                      )) ||
                      (activeInfoEntry.kind === 'customer' &&
                        isValidCoordinatePair(
                          activeInfoEntry.entry.customerLat,
                          activeInfoEntry.entry.customerLng
                        ))) && (
                      <InfoWindow
                        position={
                          activeInfoEntry.kind === 'partner'
                            ? {
                                lat: activeInfoEntry.entry.partnerLat!,
                                lng: activeInfoEntry.entry.partnerLng!,
                              }
                            : {
                                lat: activeInfoEntry.entry.customerLat!,
                                lng: activeInfoEntry.entry.customerLng!,
                              }
                        }
                        onCloseClick={() => setInfoMarkerKey(null)}
                      >
                        <div className="p-1 text-[12px] text-[#132219] space-y-1 max-w-[220px]">
                          <div className="font-bold">
                            {activeInfoEntry.kind === 'partner'
                              ? `${activeInfoEntry.entry.partnerName} (${activeInfoEntry.entry.partnerId})`
                              : `Customer: ${activeInfoEntry.entry.customerName}`}
                          </div>
                          <div>Order: {activeInfoEntry.entry.orderId}</div>
                          <div>Status: {activeInfoEntry.entry.orderStatus}</div>
                          {activeInfoEntry.kind === 'partner' &&
                            activeInfoEntry.entry.lastLocationAt && (
                              <div className="text-[11px] text-[#526058]">
                                Updated: {formatISTDateTime(activeInfoEntry.entry.lastLocationAt)}
                              </div>
                            )}
                          {activeInfoEntry.kind === 'customer' && (
                            <div className="text-[11px] text-[#526058]">
                              {activeInfoEntry.entry.customerAddress}
                            </div>
                          )}
                        </div>
                      </InfoWindow>
                    )}
                </GoogleMap>
              </APIProvider>
            </div>
          )}
        </div>

        {/* Active Deliveries List */}
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3 max-h-[520px] overflow-y-auto">
          <h3 className="font-display text-[15px] font-bold text-[#132219]">
            Active Deliveries ({active.length})
          </h3>

          {loading ? (
            <div className="py-10 text-center text-[13px] text-[#526058]">
              Loading live tracking…
            </div>
          ) : active.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <Bike className="h-7 w-7 text-[#8C9892] mx-auto" />
              <div className="text-[13px] font-semibold text-[#132219]">
                No active deliveries right now
              </div>
              <p className="text-[12px] text-[#526058]">
                Live partner coordinates appear here only while an order is Out for Delivery.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {active.map((entry) => {
                const freshness = getFreshnessLabel(entry.lastLocationAtMs);
                const isSelected = selectedOrderId === entry.orderId;
                const safeNavUrl = getSafeGoogleMapsUrl(entry.googleMapsUrl);
                return (
                  <div
                    key={entry.orderId}
                    onClick={() => {
                      setSelectedOrderId(entry.orderId);
                      if (isValidCoordinatePair(entry.partnerLat, entry.partnerLng)) {
                        setInfoMarkerKey(`partner:${entry.orderId}`);
                      } else if (
                        isValidCoordinatePair(entry.customerLat, entry.customerLng)
                      ) {
                        setInfoMarkerKey(`customer:${entry.orderId}`);
                      }
                    }}
                    className={`rounded-xl border p-3 space-y-2 text-[12px] cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#157A45] bg-[#F4F9F6]'
                        : 'border-[#E6E1D3] bg-[#FCFCFA] hover:bg-[#F5F3EB]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#132219] text-[13px]">
                          {entry.partnerName}{' '}
                          <span className="font-mono text-[11px] text-[#526058]">
                            ({entry.partnerId})
                          </span>
                        </div>
                        <div className="font-semibold text-[#157A45] tabular-nums">
                          Order {entry.orderId} · {entry.orderStatus}
                        </div>
                      </div>
                      <span
                        className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${freshness.className}`}
                      >
                        {freshness.label}
                      </span>
                    </div>

                    <div className="text-[#435249] space-y-1">
                      <div className="tabular-nums">
                        <strong>Partner GPS:</strong>{' '}
                        {isValidCoordinatePair(entry.partnerLat, entry.partnerLng)
                          ? `${entry.partnerLat!.toFixed(5)}, ${entry.partnerLng!.toFixed(5)}${
                              typeof entry.accuracyMeters === 'number'
                                ? ` (±${entry.accuracyMeters}m)`
                                : ''
                            }`
                          : 'Waiting for partner GPS permission'}
                      </div>
                      <div className="tabular-nums">
                        <strong>Destination:</strong>{' '}
                        {entry.customerName} —{' '}
                        {isValidCoordinatePair(entry.customerLat, entry.customerLng)
                          ? `${entry.customerLat!.toFixed(5)}, ${entry.customerLng!.toFixed(5)}`
                          : 'Address only'}
                      </div>
                      <div className="text-[11.5px] text-[#526058]">
                        {entry.customerAddress}
                      </div>
                      {entry.lastLocationAt && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-[#526058] tabular-nums">
                          <Clock className="h-3 w-3" />
                          Last update: {formatISTDateTime(entry.lastLocationAt)}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {entry.partnerPhone && (
                        <a
                          href={`tel:${entry.partnerPhone.replace(/[^0-9+]/g, '')}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E6E1D3] text-[11px] font-semibold text-[#132219] hover:bg-[#F5F3EB]"
                        >
                          <Phone className="h-3 w-3 text-[#157A45]" />
                          Call Partner
                        </a>
                      )}
                      {safeNavUrl && (
                        <a
                          href={safeNavUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E9F4EE] border border-[#CBE5D6] text-[11px] font-bold text-[#0F5C33] hover:bg-[#DCEEE3]"
                        >
                          <Navigation className="h-3 w-3" />
                          Google Maps
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recently Stopped Tracking Log (Completed / Cancelled) */}
      {recentStopped.length > 0 && (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-3">
          <h3 className="font-display text-[15px] font-bold text-[#132219]">
            Recently Stopped Tracking ({recentStopped.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px] min-w-[680px]">
              <thead className="text-[#526058] border-b border-[#EFECE2]">
                <tr>
                  <th className="py-2 pr-3">Order ID</th>
                  <th className="py-2 pr-3">Partner</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Stop Reason</th>
                  <th className="py-2">Last Location Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5F3EB]">
                {recentStopped.map((entry) => (
                  <tr key={entry.orderId}>
                    <td className="py-2 pr-3 font-semibold tabular-nums">
                      {entry.orderId}
                    </td>
                    <td className="py-2 pr-3">
                      {entry.partnerName} ({entry.partnerId})
                    </td>
                    <td className="py-2 pr-3 font-semibold">
                      {entry.orderStatus}
                    </td>
                    <td className="py-2 pr-3 text-[#526058]">
                      {entry.stopReason || 'Completed'}
                    </td>
                    <td className="py-2 tabular-nums text-[#526058]">
                      {entry.lastLocationAt
                        ? formatISTDateTime(entry.lastLocationAt)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
