# VEGIFY Android APK और Google Play Store AAB Build Guide (हिंदी)

यह प्रोजेक्ट अब **Capacitor 8** और pre-configured `android/` folder के साथ Android APK और Google Play Store `.aab` बनाने के लिए तैयार है।

| Setting | Value |
|---|---|
| **App Name** | `VEGIFY` |
| **Package ID (`applicationId`)** | `com.vegify.store` (पहले से मौजूद, बदला नहीं गया) |
| **Version Code / Name** | `1` / `1.0.0` (`android/app/build.gradle`) |
| **Min / Target / Compile SDK** | API `24` (Android 7.0+) / API `36` / API `36` |
| **Web Dir / Scheme** | `dist` / `https://localhost` (`usesCleartextTraffic="false"`) |
| **Installed Plugins** | `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/splash-screen`, `@capacitor/keyboard` |

> **महत्वपूर्ण स्थिति (Workspace Check):**
> इस cloud workspace में **Java, Android SDK और Gradle उपलब्ध नहीं हैं**। इसलिए यहाँ `android/` प्रोजेक्ट और सभी configuration files तैयार व sync कर दी गई हैं, लेकिन **असली APK/AAB file अभी compile नहीं हुई है**। APK/AAB आपको अपने कंप्यूटर पर **Android Studio** के ज़रिए build करनी होगी।

---

## महत्वपूर्ण: Website, PWA और Android APK Update कैसे होते हैं?
- **Firebase Data (Products, Prices, Stock, Orders, Customer Addresses):** Website, PWA और Android APK तीनों एक ही Firebase backend (`gen-lang-client-0985031868`) से real-time sync होते हैं।
- **Website / PWA UI Changes:** Service Worker के ज़रिए browser/PWA में अपने आप update का banner आता है।
- **Android APK / AAB UI या Config Changes:** Website deploy होने से **पहले से installed Android APK अपने आप update नहीं होता**। जब भी आप UI, plugins, icons, splash screen या `capacitor.config.ts` बदलें, आपको नया APK/AAB rebuild करना होगा।

---

## ज़रूरी चीज़ें (Prerequisites)
अपने कंप्यूटर पर ये install रखें:
1. **Node.js 22+ LTS** (Capacitor 8 के लिए `node >= 22` आवश्यक है)
2. **Android Studio** (नवीनतम version — इसमें JDK और Android SDK शामिल होते हैं)
3. Android Studio में **SDK Manager** से `Android SDK Platform 36` और `Android SDK Build-Tools` install करें।

---

## Step 1: Dependencies और Environment तैयार करें
अपने कंप्यूटर पर प्रोजेक्ट folder में terminal खोलकर चलाएँ:

```bash
npm install
```

अगर आप अपने deployed backend API से APK जोड़ना चाहते हैं, तो `.env.production` फाइल बनाएँ (कभी secrets न डालें):

```env
VITE_API_BASE_URL=https://your-deployed-vegify-domain.com
```

> **सुरक्षा नियम:** `ADMIN_ID` और `ADMIN_PASSWORD` केवल server environment variables में रखें — कभी `.env.production`, `VITE_*` या Android APK में न डालें।

---

## Step 2: App Icon और Splash Screen Generate करें (वैकल्पिक लेकिन Play Store के लिए अनुशंसित)
`public/pwa-512x512.png` से सभी Android density icons और splash images एक command में तैयार करने के लिए:

```bash
mkdir -p resources
cp public/pwa-512x512.png resources/icon.png
cp public/pwa-maskable-512x512.png resources/icon-foreground.png
cp public/pwa-512x512.png resources/splash.png
npx @capacitor/assets generate --android --iconBackgroundColor "#157A45" --splashBackgroundColor "#157A45"
```

---

## Step 3: Web Bundle Build और Android Sync करें
> **ध्यान दें:** `npm run build:android` अपने आप `VITE_BASE_PATH=/` सेट करता है ताकि GitHub Pages वाला `/VEGIFY/` subpath APK में न आए।

```bash
npm run android:prepare
```

*(यह command एक साथ `npm run lint`, `npm run build:android`, और `npx cap sync android` चलाता है।)*

---

## Step 4: Android Studio खोलें
```bash
npm run cap:open
```

पहली बार Android Studio खोलने पर नीचे दाईं ओर Gradle sync चलने दें। जब **"Gradle sync finished"** दिख जाए, तब आगे बढ़ें।

---

## Step 5: Android Studio में APK / AAB कैसे बनाएँ (कौन-सा विकल्प दबाएँ)

### A. Phone Testing के लिए Debug APK
1. Android Studio के ऊपर menu bar में **Build** पर क्लिक करें।
2. **Generate App Bundles or APKs** (या पुराने version में **Build Bundle(s) / APK(s)**) पर जाएँ।
3. **Build APK(s)** पर क्लिक करें।
4. Build पूरा होने पर नीचे notification में **locate** दबाएँ।
5. आपकी file यहाँ मिलेगी:
   `android/app/build/outputs/apk/debug/app-debug.apk`
6. इसे WhatsApp/USB से फोन में भेजकर install और test करें।

### B. Google Play Store के लिए Signed Release AAB (Android App Bundle)
1. Android Studio के ऊपर menu bar में **Build** → **Generate Signed App Bundle / APK...** पर क्लिक करें।
2. **Android App Bundle** चुनें और **Next** दबाएँ।
3. **Key store path** के पास:
   - **पहली बार:** **Create new...** दबाएँ।
     - सुरक्षित folder चुनकर filename लिखें जैसे `vegify-upload-key.jks`।
     - मजबूत **Store Password** और **Key Password** बनाएँ।
     - **Alias** लिखें: `vegify-upload`।
     - Validity `25` वर्ष रहने दें और अपना नाम/शहर/देश (`IN`) भरकर **OK** दबाएँ।
   - **अगली बार:** **Choose existing...** से वही `.jks` file चुनें और password डालें।
4. **Next** दबाएँ।
5. **Build Variants** में **release** चुनें और **Create** (या **Finish**) दबाएँ।
6. आपकी Play Store file यहाँ बनेगी:
   `android/app/build/outputs/aab/release/app-release.aab`

> **चेतावनी:** अपनी `.jks` keystore file, alias और passwords का सुरक्षित backup (Google Drive / Password Manager) रखें। ये खो जाने पर आप Play Store पर app update नहीं कर पाएंगे। इन्हें **कभी GitHub में commit न करें** (`.gitignore` में पहले से block है)।

### C. Command-Line (Gradle) से Release Signing (वैकल्पिक)
1. `android/keystore.properties.example` को copy करके `android/keystore.properties` बनाएँ।
2. अपनी `.jks` file `android/` में रखें और `storeFile`, `storePassword`, `keyAlias`, `keyPassword` भरें।
3. Terminal में चलाएँ:
   - **macOS / Linux:**
     ```bash
     cd android
     ./gradlew bundleRelease   # Play Store AAB
     ./gradlew assembleRelease # Signed Release APK
     ```
   - **Windows (PowerShell/CMD):**
     ```bat
     cd android
     gradlew.bat bundleRelease
     gradlew.bat assembleRelease
     ```

---

## Debug APK बनाम Release APK बनाम Play Store AAB में अंतर

| Feature | Debug APK | Release APK | Play Store AAB (`.aab`) |
|---|---|---|---|
| **उपयोग** | केवल अपने फोन पर testing के लिए | Direct distribution / sideload testing | **Google Play Store upload के लिए अनिवार्य** |
| **Signing** | Android Studio default debug key | आपकी अपनी Release/Upload keystore | आपकी अपनी Release/Upload keystore |
| **Size & Optimization** | बड़ा (debugging info शामिल) | छोटा व production build | सबसे छोटा (Play Store फोन के हिसाब से APK देता है) |
| **Play Store Upload?** | ❌ नहीं | ❌ नए apps के लिए नहीं | ✅ हाँ (अनिवार्य format) |
| **Auto Update?** | ❌ नहीं | ❌ नहीं | ✅ Play Store के ज़रिए |

---

## Play Store Version Update नियम (`versionCode` और `versionName`)
जब भी आप Play Store पर नया update upload करें, `android/app/build.gradle` में दोनों बदलें:

```gradle
versionCode 2        // हर upload पर +1 बढ़ाना अनिवार्य है (1 -> 2 -> 3...)
versionName "1.0.1"  // Customers को दिखने वाला version
```

इसके बाद `package.json` का `"version"` भी उसी के अनुसार update कर सकते हैं ताकि Footer (`About · v1.0.1`) और Android version match रहें।

---

## Firebase और Google Sign-In Checklist
- **Live Firebase Sync:** Android APK और website दोनों एक ही Firebase project और Firestore DB इस्तेमाल करते हैं — कोई code बदलाव ज़रूरी नहीं।
- **Google Sign-In (Android WebView):** Firebase Console → Authentication → Settings → **Authorized domains** में सुनिश्चित करें कि `localhost` मौजूद है।
- **Play Store App Signing / SHA Keys (जरूरत पड़ने पर):** Google Play Console में **Setup → App integrity → App signing** से SHA-1 / SHA-256 fingerprint copy करके Firebase Console → Project Settings → Android App (`com.vegify.store`) में जोड़ें।
- **External Apps:** WhatsApp checkout (`https://wa.me/...`) और Google Maps navigation (`https://www.google.com/maps/...`) Android फोन पर अपने आप native apps में खुलेंगे।
- **GPS Permission:** `AndroidManifest.xml` में `ACCESS_COARSE_LOCATION` और `ACCESS_FINE_LOCATION` जोड़े गए हैं, लेकिन ऐप केवल Delivery Partner के **"Navigate to Customer" / "Start Delivery"** या Customer के GPS button दबाने पर ही permission मांगता है।
