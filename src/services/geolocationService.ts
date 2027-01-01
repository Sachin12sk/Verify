/**
 * Browser & Capacitor Android APK compatible geolocation helpers.
 * Never tracks continuously unless the delivery partner explicitly starts live delivery.
 */

export interface DeviceGpsFix {
  lat: number;
  lng: number;
  accuracyMeters: number;
  heading?: number;
  speedKmh?: number;
  timestampMs: number;
}

export type GpsErrorCode =
  | 'unsupported'
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout'
  | 'invalid_coords';

export class DeviceGpsError extends Error {
  code: GpsErrorCode;

  constructor(code: GpsErrorCode, message: string) {
    super(message);
    this.name = 'DeviceGpsError';
    this.code = code;
  }
}

export function isValidCoordinatePair(lat?: number, lng?: number): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return !(lat === 0 && lng === 0);
}

/**
 * Great-circle distance in meters (Haversine formula) used to throttle redundant GPS uploads.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function mapGeolocationError(err: GeolocationPositionError): DeviceGpsError {
  if (err.code === err.PERMISSION_DENIED) {
    return new DeviceGpsError(
      'permission_denied',
      'Location permission denied. Please allow GPS access in your browser or Android app settings to share live location or navigate.'
    );
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return new DeviceGpsError(
      'position_unavailable',
      'GPS location is unavailable. Please turn on Location / GPS on your device and move to an open area.'
    );
  }
  if (err.code === err.TIMEOUT) {
    return new DeviceGpsError(
      'timeout',
      'Timed out waiting for GPS signal. Check that Location Services are enabled and try again.'
    );
  }
  return new DeviceGpsError(
    'position_unavailable',
    err.message || 'Unable to read device GPS location.'
  );
}

export function normalizePosition(pos: GeolocationPosition): DeviceGpsFix {
  const lat = Number(pos.coords.latitude.toFixed(6));
  const lng = Number(pos.coords.longitude.toFixed(6));
  if (!isValidCoordinatePair(lat, lng)) {
    throw new DeviceGpsError('invalid_coords', 'Received invalid GPS coordinates from device.');
  }
  const accuracyMeters =
    Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy >= 0
      ? Math.round(pos.coords.accuracy)
      : 0;
  const heading =
    typeof pos.coords.heading === 'number' &&
    Number.isFinite(pos.coords.heading) &&
    pos.coords.heading >= 0 &&
    pos.coords.heading <= 360
      ? Math.round(pos.coords.heading)
      : undefined;
  const speedKmh =
    typeof pos.coords.speed === 'number' &&
    Number.isFinite(pos.coords.speed) &&
    pos.coords.speed >= 0
      ? Number((pos.coords.speed * 3.6).toFixed(1))
      : undefined;

  return {
    lat,
    lng,
    accuracyMeters,
    heading,
    speedKmh,
    timestampMs: Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now(),
  };
}

export interface GpsErrorGuidance {
  code: GpsErrorCode;
  badgeEn: string;
  titleEn: string;
  titleHi: string;
  summaryEn: string;
  summaryHi: string;
  chromeStepsEn: string[];
  chromeStepsHi: string[];
  androidStepsEn: string[];
  androidStepsHi: string[];
  canRetry: boolean;
}

export function getGpsErrorGuidance(code: GpsErrorCode): GpsErrorGuidance {
  if (code === 'permission_denied') {
    return {
      code,
      badgeEn: 'Permission Denied',
      titleEn: 'Location permission is blocked',
      titleHi: 'लोकेशन (GPS) की अनुमति बंद है',
      summaryEn:
        'Allow Location access so VEGIFY can navigate you to the customer and share live location with Admin during active delivery.',
      summaryHi:
        'कस्टमर तक नेविगेशन और सक्रिय डिलीवरी के दौरान Admin को लाइव लोकेशन शेयर करने के लिए कृपया लोकेशन की अनुमति दें।',
      chromeStepsEn: [
        'Tap the lock or tune icon next to the website address bar.',
        'Open Permissions (or Site settings) → Location.',
        'Change it to "Allow", then tap "Retry Location Permission".',
      ],
      chromeStepsHi: [
        'ब्राउज़र के एड्रेस बार में बाईं ओर लॉक / सेटिंग्स आइकन पर टैप करें।',
        'Permissions (या Site settings) → Location खोलें।',
        '"Allow" चुनें और फिर "Retry Location Permission" दबाएँ।',
      ],
      androidStepsEn: [
        'Open Android Settings → Apps → Chrome (or VEGIFY App).',
        'Tap Permissions → Location → "Allow only while using the app".',
        'Return here and tap "Retry Location Permission".',
      ],
      androidStepsHi: [
        'फोन की Settings → Apps → Chrome (या VEGIFY App) खोलें।',
        'Permissions → Location → "Allow only while using the app" चुनें।',
        'वापस आकर "Retry Location Permission" बटन दबाएँ।',
      ],
      canRetry: true,
    };
  }
  if (code === 'position_unavailable') {
    return {
      code,
      badgeEn: 'GPS Disabled / Unavailable',
      titleEn: 'Device GPS / Location Services are off or unavailable',
      titleHi: 'फ़ोन का GPS / लोकेशन बंद है या सिग्नल नहीं मिल रहा है',
      summaryEn:
        'Your device could not provide a real GPS fix. Make sure Location Services are turned ON (never uses fake/default coordinates).',
      summaryHi:
        'फ़ोन से असली GPS लोकेशन नहीं मिली। कृपया सुनिश्चित करें कि फ़ोन की Location / GPS सेवा चालू है।',
      chromeStepsEn: [
        'Check that Location is enabled in your computer or phone system settings.',
        'Move near a window or open area for a clearer GPS signal.',
        'Tap "Retry Location Permission" to try again.',
      ],
      chromeStepsHi: [
        'फ़ोन या कंप्यूटर की सेटिंग्स में Location (GPS) चालू है या नहीं जाँचें।',
        'बेहतर सिग्नल के लिए खिड़की या खुले स्थान पर जाएँ।',
        'दोबारा जाँचने के लिए "Retry Location Permission" दबाएँ।',
      ],
      androidStepsEn: [
        'Swipe down from the top of your Android screen and turn ON "Location".',
        'Open Settings → Location → Location Services → enable "Google Location Accuracy".',
        'Return here and tap "Retry Location Permission".',
      ],
      androidStepsHi: [
        'फ़ोन की स्क्रीन ऊपर से नीचे स्वाइप करें और "Location" चालू करें।',
        'Settings → Location → Location Services में "Google Location Accuracy" चालू करें।',
        'वापस आकर "Retry Location Permission" दबाएँ।',
      ],
      canRetry: true,
    };
  }
  if (code === 'timeout') {
    return {
      code,
      badgeEn: 'Signal Timeout',
      titleEn: 'Timed out waiting for GPS signal',
      titleHi: 'GPS सिग्नल मिलने में समय लग रहा है',
      summaryEn:
        'Location services took too long to respond. Make sure GPS is turned on and try again in an open area.',
      summaryHi:
        'लोकेशन सेवा से जवाब मिलने में देर हो रही है। कृपया GPS चालू रखें और खुले स्थान पर फिर से कोशिश करें।',
      chromeStepsEn: [
        'Confirm Location Services are turned ON on your device.',
        'Check your mobile data or Wi-Fi connection.',
        'Tap "Retry Location Permission".',
      ],
      chromeStepsHi: [
        'जाँचें कि फ़ोन में Location / GPS चालू है।',
        'मोबाइल डेटा या Wi-Fi कनेक्शन जाँचें।',
        'फिर से "Retry Location Permission" दबाएँ।',
      ],
      androidStepsEn: [
        'Turn Location OFF and back ON in Quick Settings to refresh GPS.',
        'Step outdoors or away from thick indoor walls for a faster fix.',
      ],
      androidStepsHi: [
        'GPS रीफ्रेश करने के लिए Quick Settings में Location बंद करके दोबारा चालू करें।',
        'जल्दी सिग्नल पाने के लिए खुले स्थान में जाएँ।',
      ],
      canRetry: true,
    };
  }
  if (code === 'invalid_coords') {
    return {
      code,
      badgeEn: 'Invalid GPS Data',
      titleEn: 'Received an invalid GPS reading',
      titleHi: 'सही GPS लोकेशन प्राप्त नहीं हुई',
      summaryEn:
        'The device returned incomplete coordinates, so VEGIFY did not use fake or default values. Please retry.',
      summaryHi:
        'फ़ोन से अधूरी लोकेशन मिली इसलिए कोई नकली लोकेशन इस्तेमाल नहीं की गई। कृपया दोबारा कोशिश करें।',
      chromeStepsEn: ['Move slightly or refresh the page and tap Retry.'],
      chromeStepsHi: ['थोड़ा आगे बढ़ें या पेज रीफ्रेश करके फिर से कोशिश करें।'],
      androidStepsEn: ['Ensure Google Location Accuracy is enabled and tap Retry.'],
      androidStepsHi: ['Google Location Accuracy चालू करें और Retry दबाएँ।'],
      canRetry: true,
    };
  }
  return {
    code: 'unsupported',
    badgeEn: 'GPS Unsupported',
    titleEn: 'GPS is not supported in this browser or device',
    titleHi: 'इस ब्राउज़र या डिवाइस में GPS सपोर्ट उपलब्ध नहीं है',
    summaryEn:
      'Open VEGIFY in the latest Google Chrome or Android app to enable live GPS navigation and sharing.',
    summaryHi:
      'लाइव GPS नेविगेशन और लोकेशन शेयरिंग के लिए कृपया Google Chrome या VEGIFY Android ऐप का उपयोग करें।',
    chromeStepsEn: [
      'Open this Delivery Partner Panel in Google Chrome over HTTPS.',
    ],
    chromeStepsHi: [
      'इस Delivery Partner Panel को Google Chrome (HTTPS) में खोलें।',
    ],
    androidStepsEn: [
      'Update Android System WebView / Chrome from the Play Store.',
    ],
    androidStepsHi: [
      'Play Store से Chrome / Android System WebView अपडेट करें।',
    ],
    canRetry: false,
  };
}

export async function queryGeolocationPermission(): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
  if (!('permissions' in navigator) || !navigator.permissions?.query) return 'prompt';
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    return status.state;
  } catch {
    return 'prompt';
  }
}

export function observeGeolocationPermission(
  onChange: (state: PermissionState) => void
): () => void {
  if (
    typeof navigator === 'undefined' ||
    !('permissions' in navigator) ||
    !navigator.permissions?.query
  ) {
    return () => {};
  }
  let active = true;
  let statusRef: PermissionStatus | null = null;
  const handler = () => {
    if (active && statusRef) onChange(statusRef.state);
  };
  navigator.permissions
    .query({ name: 'geolocation' as PermissionName })
    .then((status) => {
      if (!active) return;
      statusRef = status;
      onChange(status.state);
      status.addEventListener?.('change', handler);
    })
    .catch(() => {
      // Some WebViews do not implement Permissions API for geolocation
    });
  return () => {
    active = false;
    statusRef?.removeEventListener?.('change', handler);
  };
}

export function getCurrentDeviceLocation(
  options: PositionOptions = {
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 5000,
  }
): Promise<DeviceGpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new DeviceGpsError(
          'unsupported',
          'GPS geolocation is not supported on this device or browser.'
        )
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        try {
          resolve(normalizePosition(pos));
        } catch (err) {
          reject(err);
        }
      },
      (err) => reject(mapGeolocationError(err)),
      options
    );
  });
}

/**
 * Attempts a high-accuracy GPS fix first; if unavailable or timed out (common indoors or on desktop),
 * falls back once to real network/device geolocation (still genuine coordinates — NEVER fake/default).
 * Never retries on permission_denied or unsupported.
 */
export async function getCurrentDeviceLocationWithFallback(): Promise<DeviceGpsFix> {
  try {
    return await getCurrentDeviceLocation({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 5000,
    });
  } catch (err) {
    if (
      err instanceof DeviceGpsError &&
      (err.code === 'position_unavailable' || err.code === 'timeout')
    ) {
      return await getCurrentDeviceLocation({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 30000,
      });
    }
    throw err;
  }
}

/**
 * Builds an official Google Maps turn-by-turn navigation URL.
 * Works across mobile web, desktop web, and Capacitor Android APK (launches Google Maps app).
 */
export function buildGoogleMapsTurnByTurnUrl(params: {
  destinationLat?: number;
  destinationLng?: number;
  destinationAddress?: string;
  originLat?: number;
  originLng?: number;
  navigate?: boolean;
}): string | null {
  const hasDestCoords = isValidCoordinatePair(params.destinationLat, params.destinationLng);
  const cleanAddr = (params.destinationAddress ?? '').trim();
  const destination = hasDestCoords
    ? `${params.destinationLat!.toFixed(6)},${params.destinationLng!.toFixed(6)}`
    : cleanAddr.length >= 4
      ? cleanAddr
      : '';
  if (!destination) return null;

  const qs = new URLSearchParams({
    api: '1',
    destination,
    travelmode: 'driving',
  });
  if (isValidCoordinatePair(params.originLat, params.originLng)) {
    qs.set('origin', `${params.originLat!.toFixed(6)},${params.originLng!.toFixed(6)}`);
  }
  if (params.navigate !== false) {
    qs.set('dir_action', 'navigate');
  }
  return `https://www.google.com/maps/dir/?${qs.toString()}`;
}

export function getSafeGoogleMapsUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.google.com' || parsed.hostname === 'maps.google.com')
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
