# Unified Android candidate: build and device verification

The existing companion remains `com.fovyn.health`; the opt-in unified build (`-PfovynUnified=true`) is `com.fovyn.app`. Separate app identities have separate Android storage and Health Connect grants. Installing the candidate does not update, uninstall, or revoke the companion. The web application remains separately available.

## Build and distribution

The **Fovyn unified Android candidate** Actions workflow builds on `v22-integration` pushes and accepts manual dispatches. It first unit-tests and builds the default companion, checking that its package identity is unchanged, then unit-tests and builds the unified application. It uses the existing CI signing secrets when all are configured; no new secrets are required. A permanently signed artifact is verified against the pinned certificate, package ID, version name and version code. If a previous signed unified candidate exists, it also checks certificate compatibility and increasing version codes. A signed candidate still cannot update the old companion because the package IDs differ.

If signing is unavailable, a candidate-branch push fails closed. A manual dispatch with the explicit **allow_debug** option may emit a clearly labelled debug/test-signed artifact. A debug artifact is for disposable verification only. Android may require uninstalling that *candidate* before replacing it with a permanently signed build, which clears its local state. Do not uninstall the original companion. The debug artifact is not published as a public release.

Actions artifacts contain the APK and SHA-256 checksum. A deliberate manual dispatch can publish a verified permanently signed candidate to a separately named GitHub prerelease (`fovyn-unified-candidate-v2.2.0`) after the build succeeds. Existing signed companion releases and their immutable assets are not modified. The candidate is not a hardware-certified replacement; its prerelease designation is intentional.

## Before enabling sync on a real phone

1. Keep the original companion installed and operational; do not remove its permissions or sign it out simply to test the new UI.
2. Install the unified APK and sign in to the same Fovyn account. Verify all existing modules, logout, account switching, Android Back, launch persistence and offline/error states first, while unified health sync is disabled.
3. Verify camera permission request and barcode scanning; exercise both denial and re-grant. Test any required photo selection or external/deep-link navigation.
4. Inspect the native Health Connect permission screen and compare the available records with Samsung Health. Confirm explicit background read permissions when the Android/Health Connect version provides them.
5. Before testing actual ingestion, prevent an overlapping writer during the test window by stopping the old app's scheduled sync deliberately (without uninstalling it). Confirm the previous successful sync is current and the new application is reading the same device/store with the full required permissions. Never enable both apps merely to test idempotency against live personal records.
6. Enable unified sync intentionally, run Sync Now, and check that the existing imported exercise/sleep source identities, overridden cycling distance and manually corrected active durations remain unchanged. Compare actual steps, cycling-equivalent steps, combined activity, workout energy, active energy, and total energy separately. Samsung Health may expose incomplete data to Health Connect; never manufacture a replacement value.
7. Repeat Sync Now, checking count and values, then wait for Android to schedule a background run. Thirty minutes is a WorkManager request interval, not a guaranteed execution cadence. Verify the last successful sync advances only after success. Test expiry/refresh, revoked permissions, and account logout without accepting uploads under another account.
8. Restore the original companion's normal scheduling after the test if the unified candidate has not been explicitly approved as replacement. If the candidate is approved later, document the handover and retire the old companion only after explicit owner approval.

## Existing production contract audit

The production schema was inspected read-only. Exercise and sleep upserts use `(owner_id,is_test,provider,source_record_id)` and are independent of the per-installation device identifier. Daily summaries upsert per owner/date; cursor and connection rows include the device ID. The ingestion/finalization functions are callable by `service_role`, not `authenticated`; the authenticated Edge Function determines the owner from the actual token. Distance and duration preservation triggers are installed on imported workouts and cycling daily credit is refreshed by a separate trigger.

Importantly, current snapshot reconciliation marks missing exercise and sleep records as deleted within the snapshot window, independent of device ID. Identical complete snapshots are row-idempotent, but stale or incomplete overlapping snapshots can change values or temporarily mark records absent. This is why the candidate must default to no uploads and why real-device testing must use one active writer at a time. No production ingestion procedure, cursor scheme, or identity semantics are changed by this release.

Local Mac QA lacks a usable JDK, Gradle, Android SDK, ADB and emulator. The CI runner supplies the Android build prerequisites; an APK build and JVM tests do not constitute emulator or physical-device testing. Record the exact CI run and artifact plus later hardware test results separately.
