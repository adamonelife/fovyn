# Unified Android shell (V2.2 candidate)

The existing Kotlin/Health Connect Gradle project gains an optional unified variant rather than a second native project or a Capacitor rewrite. This keeps the existing ingestion, WorkManager, database identity, Android permissions and native sync screen unchanged at the architectural boundary. The unified launcher hosts the same live HTTPS Fovyn frontend and relative `/api` routes as the browser. No local frontend copy, build-time API URL rewrite or additional backend service is required; frontend updates remain available independently of native releases. Capacitor would introduce a second Android project/runtime and bridge wrappers for native code already present in this repository; direct Android WebView is the smaller change here.

## Separate install identity

- Default `gradle -p android-companion assembleRelease`: existing `com.fovyn.health`, original launcher and manifest.
- `gradle -p android-companion -PfovynUnified=true assembleDebug` (or approved signed release): candidate `com.fovyn.app`, Fovyn launcher and its own isolated app storage, permissions, and WorkManager.
- The unified package does **not** register the old companion's `fovyn-health://` external intent links. Internal trusted WebView links open the native panel directly. The companion remains installed and can continue syncing until explicit cutover.
- The package identifiers differ, so this is a parallel install, not an in-place upgrade. Health Connect permissions must be requested for the new package. Future unified updates must retain the package and signing certificate. No old APK is replaced by the build.

## Web and native capabilities

The WebView loads only the exact Fovyn HTTPS origin in the main frame. Other explicitly selected HTTPS links open the device's browser; unsafe schemes and untrusted redirects are denied. SSL errors fail closed, file and mixed-content access are disabled, and native messaging is origin- and main-frame-restricted. Unsupported secure authentication bridge capability produces a clear update prompt rather than an insecure fallback. Android Back follows available same-origin history, otherwise backgrounds the task so that unfinished workout state is not destroyed accidentally. Existing in-app Back/Close actions remain available.

The compact native Health Connect button opens the existing sync panel. Android system bars, cutouts and keyboards are accommodated by window insets. Navigation/rotation does not recreate the WebView on ordinary orientation changes. The shell shows a network-error retry screen for failed main-frame loads. This hosted architecture relies on a network connection for first load; the existing web service worker can help with previously cached assets, but full offline operation is not guaranteed.

Barcode scanning uses the free, on-device Apache-2.0 [ZXing Android Embedded 4.3.0](https://github.com/journeyapps/zxing-android-embedded) camera scanner in the unified build. The web Nutrition scanner receives only an EAN/UPC result (not camera images) through its own origin-scoped native message channel. Existing checksum validation, product lookup, manual entry, browser camera scanning and database provenance are unchanged. Native WebView camera permission requests, where needed, allow video only from the trusted Fovyn origin. No third-party barcode recognition service is used.

## Verification limits

The build requires Java 17, Gradle and Android SDK 36. The local workstation used for this shell change did not have an Android runtime/SDK; Android assemble and unit tests are delegated to the release build environment. Physical Samsung verification remains necessary for secure login, Health Connect grant and background/manual sync, camera scanner, app resume and offline network behavior. The old companion must not be retired until those checks pass and cutover is explicitly approved.
