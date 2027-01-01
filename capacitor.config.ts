import type { CapacitorConfig } from '@capacitor/cli';
import type { KeyboardResize, KeyboardStyle } from '@capacitor/keyboard';

/**
 * Capacitor configuration for VEGIFY Android APK / Google Play Store AAB.
 *
 * Existing Package ID preserved: com.vegify.store
 * App Name: VEGIFY
 *
 * Important:
 * - Web deployments (GitHub Pages / hosting) do NOT auto-update an already-installed
 *   Android APK's bundled HTML/JS/CSS. Only live Firebase data (products, prices, stock,
 *   orders, addresses) syncs automatically in real time.
 * - After UI or Capacitor config changes, rebuild the APK/AAB with:
 *     npm run android:prepare && npm run cap:open
 */
const config: CapacitorConfig = {
  appId: 'com.vegify.store',
  appName: 'VEGIFY',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    zoomEnabled: false,
    loggingBehavior: 'production',
    backgroundColor: '#157A45',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      launchFadeOutDuration: 220,
      backgroundColor: '#157A45',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#157A45',
      overlaysWebView: false,
    },
    Keyboard: {
      resize: 'body' as KeyboardResize,
      style: 'LIGHT' as KeyboardStyle,
      resizeOnFullScreen: true,
    },
  },
};

export default config;
