# Fovyn V2.2 Android candidate

## Release boundary

The existing `com.fovyn.health` companion is the production health integration and remains operational and installable. The candidate is a separate Android package (`com.fovyn.app`) with the same existing web application and reused native Kotlin Health Connect functionality. It is not an in-place companion update: Android permissions, secure local storage, login and WorkManager schedules are isolated by package. The desktop/browser app remains independent.

The candidate must not automatically become a second health writer. Initial installation is for web navigation, login, camera, permissions and read-only health checks. Reconciliation uses a rolling window and stable Health Connect source IDs; server uniqueness prevents literal duplicate IDs, but simultaneous writers with different exports may still replace daily summaries or reconcile absent records. Do not enable the candidate's real upload/background sync until the old writer is paused and the user explicitly accepts the transition. Do not uninstall or retire the old companion during the candidate stage.

## Device acceptance checklist

1. Install the separately signed candidate on the primary Samsung phone, without uninstalling Fovyn Health.
2. Open Fovyn and sign in once. Confirm Training, Manual Workout, Personal Bests, Nutrition, Reading, Weekly, Recovery, Finance and Goals render; test app/system back and reopen login persistence.
3. Open the native Health Connect panel, grant read access and verify status. Check that the new app has distinct permissions in Health Connect and that background/upload opt-in is initially off. Confirm the old companion still syncs.
4. Scan a known barcode or use manual entry; test permission denial and camera retry. Check Android backgrounding and rotation.
5. Before a real upload, explicitly agree on a controlled single-writer trial. Use **Sign out** in the old companion (its worker has no session after that) without uninstalling it or deleting server data; enable candidate sync only on the primary phone. Compare status, imported counts, actual steps, active calories, sleep and exercise records. Repeated synchronisation must not create new duplicate source IDs. Verify the existing manual cycling distance and duration remain intact; 5.67 km should retain a 4,725-step equivalent credit. If the candidate is paused or fails, sign back into the old companion to restore the original writer.
6. Sign out and verify background sync no longer uploads; sign in again and confirm account-scoped permission/activation state. Allow Android to schedule WorkManager rather than assuming exact 30-minute execution.
7. After successful device verification, explicitly approve retirement or keep the old companion as fallback. No automatic retirement is part of this release.

No paid AI services, new health backend, destructive migration, or redesign of existing modules is required. A signed APK and CI report demonstrate build/signing success, not physical Samsung or Health Connect runtime acceptance.

## V2.2.1 failed Samsung acceptance — 3 December 2026

Adam reported that the app reaches the React error screen, “Fovyn couldn’t restore your session,” but never reaches the login or authenticated home screen. This establishes that the trusted page and its JavaScript rendered; it does not establish network failure, expired credentials, or a specific native storage exception. The previous implementation discarded the error and offered only a reload, so the physical exception cannot be reconstructed from the screenshot alone.

For investigation of this failure, use only application-specific, redacted diagnostic output. On an authorised USB-debugging device with Android platform tools installed, capture cold launch and the observed failure (`adb logcat -v brief -s FovynStartup FovynNativeAuth FovynHealthCheck`). Do not collect authentication request payloads, token values, URLs containing query strings, unrelated logcat output, or health record contents. The existing companion must remain installed and syncing; do not clear app data or enable unified uploads to reproduce this failure.

The corrective candidate must reach a usable login screen or authenticated homepage in Android runtime before promotion. Verify fresh installation, invalid/expired credentials, sign-in recovery without clearing app data, cold/warm reopening, and bounded retry. Verify Health Connect through the authenticated in-app Account or Weekly entry; keep its local read-only checks distinct from the companion's server sync. Real Samsung acceptance and separate approval are still required before any single-writer migration.
