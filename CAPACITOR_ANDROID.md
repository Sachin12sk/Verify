# Converting VEGIFY into an Android APK (Capacitor)

VEGIFY is structured as a mobile-first React + Vite + PWA app with `capacitor.config.ts` already configured for Android packaging.

## Prerequisites
- Node.js 20+
- Android Studio (with Android SDK & Gradle)
- Your deployed HTTPS VEGIFY server URL (e.g. `https://your-domain.com`)

## Step-by-Step Build Instructions

1. **Set the backend API URL for the APK build**
   Create `.env.production` (do not commit secrets):
   ```bash
   VITE_API_BASE_URL=https://your-domain.com
   ```

2. **Install Capacitor packages**
   ```bash
   npm install @capacitor/core @capacitor/android
   npm install -D @capacitor/cli
   ```

3. **Build the web bundle**
   ```bash
   npm run build
   ```

4. **Initialize Android project & sync assets**
   ```bash
   npx cap add android
   npx cap sync android
   ```

5. **Open in Android Studio & generate APK**
   ```bash
   npx cap open android
   ```
   In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## Notes
- WhatsApp checkout (`https://wa.me/...`) opens the native WhatsApp app on Android automatically.
- Keep `ADMIN_ID` and `ADMIN_PASSWORD` configured ONLY on the server environment secrets — never inside the Android APK build.
- Replace `android/app/src/main/res` launcher icons from `public/pwa-512x512.png` if desired.
