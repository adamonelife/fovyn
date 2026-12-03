# V2.2 Health Connect: coexistence safety and device test

The unified app deliberately reuses `HealthReader`, `HealthSnapshot`, the existing
Health Connect record types, WorkManager worker and existing `health-sync` Edge
function. No database migration, new health ingestion endpoint or change to the
production record identity is needed. A separate app installation has its own
Health Connect grants, device ID and local sync state.

## One active writer

The existing server reconciliation is not a multi-device merge protocol:

- Imported workouts and sleep records upsert by owner, test context, provider
  and Health Connect source record ID; repeated identical records do not create
  new exercise or sleep rows. Daily summaries replace values for the owner/date,
  not add to them. Each installation maintains its own snapshot cursor.
- A primary sync can change the primary connection. The complete rolling
  14-day reconciliation soft-deletes records absent in the incoming snapshot.
  Two simultaneously writing apps may interfere if either sees stale,
  incomplete or different Health Connect exports. It is unsafe to infer that
  different installations always receive the same source IDs or records.
- Unified upload and background work are **off by default**. Permission grants
  do not activate it. The read-only check inspects the existing full snapshot
  locally and reports counts; it never calls the ingestion endpoint.
- Activation requires sign-in, base read permissions and an explicit checkbox
  acknowledging that the old companion is paused and this is the same source
  phone. Approval is bound to the current authenticated session generation;
  logging out or changing sessions/accounts invalidates approval. New tasks check
  both activation and account identity before and after reading the snapshot.
- The old app is never automatically disabled, uninstalled or changed. Pause
  unified sync to cancel its scheduled periodic and immediate work. An upload that
  has already started may finish before a pause or logout completes.

## Device verification (Samsung hardware required)

1. Keep the old Fovyn Health companion installed and syncing normally. Verify its
   last successful sync and note the latest Health Connect exercise and sleep
   entries, manual cycling distance, actual exercise duration and daily summary.
2. Install the unified test APK alongside it. Sign in using the existing Fovyn
   web account; check all primary app modules and then open native Health Sync.
   It should show the signed-in account without a second password prompt.
3. Grant the unified app its own Health Connect read permissions. Review the
   optional background grant independently. **Do not enable uploads yet.** Use
   “Check data access (no upload)” to verify the recent snapshot; inspect the
   Samsung Health / Health Connect source records and compare the read-only
   counts with the known source. Confirm revoking permissions prevents reads.
4. Only after the initial read-only checks, and with the owner's permission to
   test the writer transition, temporarily pause the old companion using
   Android settings → Apps → Fovyn Health → Force stop. Leave it installed and
   do not reopen it while unified ingestion is enabled. Do not revoke Samsung
   Health's own export permissions. This prevents an overlapping writer; verify
   the old app has not synced again before proceeding. If pause cannot be
   confirmed, keep unified upload disabled.
5. On the **same primary phone**, acknowledge the checkbox and enable unified
   sync, then use Sync now. After the first upload and before continuing, verify that
   the existing workouts still have the same IDs, no duplicate exercises or
   sleep sessions exist, manually corrected cycling distance and active duration
   remain intact, and the synced health summary matches available source data.
   Run Sync now again to verify repeat reconciliation, ideally after checking
   account and permission state. A changed last-modified time or current-day
   aggregate can legitimately yield a different snapshot fingerprint.
6. With background permission available and granted, observe scheduled work
   across multiple Android scheduling windows. WorkManager targets approximately
   30 minutes and connected network, not a guaranteed exact interval. Verify
   last sync/status, temporary network error recovery, permission revocation and
   regrant, expired web session, logout, and account change. A later sign-in
   requires fresh activation; no old account's snapshot may be submitted under
   a new account.
7. Confirm six km of stationary bike distance yields 5,000 estimated equivalent
   steps (5.67 km → 4,725). Actual steps, cycling-equivalent steps and combined
   goal-equivalent activity remain separately displayed. Confirm daily active
   energy is not increased by adding total workout energy. Compare actual values
   shared by Health Connect, not all values displayed in Samsung Health.
8. Pause unified sync and confirm its work is canceled before reopening the old
   companion if rollback is necessary. Explicit owner approval and successful
   physical device testing are required before retiring the old app.

## Preserved source and calculation behavior

The unchanged backend retains the manual cycling distance and active exercise
duration triggers, source record IDs, source attribution, per-date aggregates,
`cycle-distance-v2`, and provisional duration/intensity fallback. HealthReader
continues to request aggregate steps, active and total energy, workouts,
distances, heart rate and sleep. Workout-associated total energy is attributed
as Health Connect total calories, not treated as extra daily active energy.
Existing non-null daily steps and active-calorie fields use the companion's
legacy zero fallback for unavailable aggregates; this is not proof of actual
zero activity. Unknown optional energy values remain nullable. Independent
resting-energy coverage is not newly inferred. Samsung Health may not export
every measurement to Health Connect; no new source data is manufactured.

Stage B builds are installation candidates only. Local JVM/policy tests cannot
verify actual Health Connect provider availability, data completeness, Android
work scheduling or Samsung device permissions. The physical device test is a
release gate for migration, not a completed validation.
