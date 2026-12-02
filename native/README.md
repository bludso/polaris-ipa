# Polaris Native (Expo / React Native)

Standalone mobile Polaris client — cloud-backed accounts, library sync, device handoff, and playback, all against the Polaris backend over HTTPS. No Electron, no localhost, no hardcoded server IPs.

- SDK: Expo SDK 58 (expo-router, zustand, @tanstack/react-query, expo-secure-store, expo-sqlite, expo-audio)
- Package: `com.polaris.music`
- Backend: `polaris/backend` (Express + sql.js, JWT auth, `/sync` WebSocket hub)

## Server URL

The app resolves its API base URL in this order:

1. In-app override (auth screen → Server settings, stored in SecureStore under `polaris.api-url`)
2. `EXPO_PUBLIC_POLARIS_API_URL` env var at build time
3. `extra.polarisApiUrl` in `app.json` (empty by default → the auth screen shows the server field until configured)

Loopback addresses (`localhost`, `127.*`, `0.0.0.0`, `::1`) are rejected. Use your LAN IP or the Oracle Cloud hostname — e.g. `https://92-5-175-78.nip.io`.

Secrets (JWT secret, data dir, port) live only in the backend's server-side `.env`. Nothing secret is bundled into the app.

## Local Android APK (Windows)

Short-path staging is required — OneDrive + long Gradle paths break CMake on Windows.

```bash
# 1. stage the app outside OneDrive
robocopy polaris\native C:\p /MIR /XD node_modules .expo

# 2. pin CMake 3.31.6 — append to C:\p\android\build.gradle:
#    subprojects {
#      plugins.withId('com.android.application') { android.externalNativeBuild.cmake.version = '3.31.6' }
#      plugins.withId('com.android.library')     { android.externalNativeBuild.cmake.version = '3.31.6' }
#    }

# 3. build
cd /c/p/android
export ANDROID_HOME=C:/Users/anton/bin/android
export JAVA_HOME="C:/Users/anton/bin/jdk/jdk-21.0.13.1+2"
./gradlew assembleRelease -Pexpo.android.cmakeObjectPathMax=260
```

Output: `C:\p\android\app\build\outputs\apk\release\app-release.apk` (all four ABIs, minSdk 24, targetSdk 36, debug-signed — re-sign for Play).

## EAS builds

`eas.json` has these profiles:

- `development` — dev client, internal distribution
- `preview` — standalone installable APK (`buildType: "apk"`), internal distribution
- `production` — Play Store AAB (`android` only, `autoIncrement: false`; versions come from `app.json`/`package.json`)
- `ios_internal` — iOS internal distribution (Ad Hoc/TestFlight)

Before building, replace the placeholder env in `eas.json` with the real backend URL:

```json
"env": { "EXPO_PUBLIC_POLARIS_API_URL": "https://92-5-175-78.nip.io" }
```

```bash
npx eas-cli@latest build --profile preview        # Android APK
npx eas-cli@latest build --platform ios --profile ios_internal
```

## iOS signing and TestFlight

1. **Apple Developer account** — paid program required for device installs/TestFlight.
2. **Credentials** — first `eas build --platform ios` prompts to generate/register them with Apple (distribution certificate + provisioning profile). EAS stores them on its servers; no local keychain needed.
3. **App Store Connect** — `eas submit` requires:
   - `appleId` (Apple ID email)
   - `ascAppId` — App Store Connect app ID (create the app in ASC first: `My Apps → + → New App`, bundle id `com.polaris.music`)
   - `appleTeamId` — from developer.apple.com → Membership
   These go in `eas.json → submit.production` (placeholders are in place).
4. **TestFlight** — `eas submit --platform ios --profile production` uploads the `production`-profile build (must be `distribution: "store"` — add that profile or run `eas build --platform ios` with store distribution) to ASC. Add internal testers under TestFlight, then install via the TestFlight app.
5. **Device install without TestFlight** — internal distribution (`ios_internal` profile) with your device UDID registered in the provisioning profile; EAS gives you a QR/install link.

A preconfigured alternative for CI: `.github/workflows/ios-native.yml` in the repo root builds an unsigned IPA + simulator zip on a macOS runner.
