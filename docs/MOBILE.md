# Mobile builds and device checks

The native apps bundle the static export through Capacitor 9.2.0. Both use app.vyora.gym. They load their own assets and send only gym API requests to the HTTPS origin compiled into the app. Browser builds use relative URLs. Never put credentials into NEXT_PUBLIC_GYM_ORIGIN. Build in a separate directory from a pending web deployment, or run npm run build again before deploying the web app.

## Android

Install JDK 21, current Android command-line tools, SDK Platform 37.0 and matching build tools. Read and accept the Android SDK terms in SDK Manager. Set ANDROID_HOME to the SDK root and JAVA_HOME to JDK 21. The wrapper is included. The app targets API 37, minimum API 26. Health Connect requires a compatible newer system or provider.

```sh
npm ci
NEXT_PUBLIC_GYM_ORIGIN=https://vyora-v2-staging.manideep-reviews.workers.dev npm run mobile
cd android
./gradlew assembleDebug --no-daemon --max-workers=3
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Select the installed apksigner version. Use a disposable device profile and a staging member. For the configured production origin omit NEXT_PUBLIC_GYM_ORIGIN from the build environment. Never distribute a debug build as a signed production release. Use Android Studio → Build → Generate Signed Bundle only after arranging protected signing keys and approving distribution.

The Kotlin plugin lives in android/app/src/main/java/app/vyora/gym/VyoraHealthPlugin.kt. MainActivity.java registers it. AndroidManifest.xml declares read-only permissions and a permission rationale activity. Health Connect client 1.1.0 aggregates daily steps and active kcal. On older compatible devices install or update Health Connect in Google Play. On newer systems open Settings → Health Connect → App permissions. Background read permission can be requested separately when available. There is no scheduled background sync job.

## iOS

Use a Mac with Xcode compatible with the pinned Capacitor SDK, Swift Package Manager and iOS 16 or later. Run from the repository root.

```sh
npm ci
NEXT_PUBLIC_GYM_ORIGIN=https://vyora-v2-staging.manideep-reviews.workers.dev npm run mobile
npx cap open ios
xcodebuild -project ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Resolve Swift packages and select the correct Apple development team for the App target. Verify app.vyora.gym, HealthKit under Signing & Capabilities, App.entitlements and the Health read usage description in Info.plist. Use a matching provisioning profile to run on a device. ios/App/App/VyoraHealth.swift implements the plugin and CapacitorView.swift instantiates its controller. HealthKit hides individual read denial. Successful completion of a permission dialog cannot establish permission to read. Check Apple Health → profile → Apps and Services. This build syncs in the foreground only. Distribution needs an appropriate developer account, signing and review.

## Contract and privacy

device/health.ts calls status, connect, sync, disconnect and enableBackground on VyoraHealth. Responses describe availability, connection, last update in milliseconds, background capability and a map of local day strings to optional steps and kcal. Empty readings remain absent. Only read steps and active energy for today and the previous six local days. Heart rate and weight are manual. Profile → Health sync offers explicit sync. Returning to the app checks the active account before refresh. Disconnect clears the local connection and synced readings. OS permissions must be revoked separately. Logout removes the link. A different member must explicitly connect. Do not connect personal health data in a shared OS profile. Verify privacy settings before account switches.

device/api.ts uses CapacitorHttp with HTTPS and redirects disabled. The native session token lives in memory and goes only into X-Vyora-Session. Cold starts require sign-in. Password login needs no Google configuration. A new Google user must request access in the browser first. After approval use the system browser phone sign-in at /?phone=1 and enter the one-use code within two minutes. Never use an embedded Google login. The Worker verifies the signed Google identity and consumes the code once. No app-scheme redirects are registered. Test external browser navigation and return on each platform.

## Device acceptance list

1. Use a staging build and an isolated test member. Check that missing or unsupported health providers show guidance. Log manual readings before connecting. Try refusal, steps only, energy only, both, revocation and locked device.
2. Compare seven local dates against the OS source totals. Include a true zero, missing data, overlapping workouts and daylight saving. Check resume and repeated sync for double counting. Check last sync and explicitly decline optional Android background reads.
3. Open a live workout, use numeric keyboards, lock, rotate and reopen the device. Verify elapsed time, pause, rest countdown, persistence and bottom insets. Check slow or unavailable networks, logout and restarting the process.
4. Disconnect. Switch accounts mid-refresh. Verify separation, no automatic reconnection and no imported readings in a protected export. Test backup and calendar file delivery through the WebView and restore in a new profile before relying on those downloads.
5. Check the browser sign-in handoff, expired code, reuse, cancellation and disabling a user. Inspect only redacted network metadata. Remove test authorizations and test files.

The release report distinguishes compilation from hardware testing. These steps are the remaining device checks.
