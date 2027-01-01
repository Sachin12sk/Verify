/**
 * Capacitor configuration for future Android APK packaging.
 * Run `npm install @capacitor/core @capacitor/cli @capacitor/android`
 * followed by `npm run build && npx cap add android && npx cap sync android`.
 */
const config = {
  appId: 'com.vegify.store',
  appName: 'VEGIFY',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#157A45',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#157A45',
    },
  },
};

export default config;
