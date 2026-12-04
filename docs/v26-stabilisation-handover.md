# V2.6 handover — 4 December 2026, Asia/Makassar

Update: Adam explicitly authorised the narrowly scoped V2.6.1 historical workout correction; it is now the stable web baseline. See [release and instructions](v261-historical-workouts.md). All remaining freeze and health safeguards remain in effect; this original handover is retained as prior release evidence.

Baseline frozen for Saturday 5 and Sunday 6 December. Use the existing Samsung app normally; no test records, new APK, login reset, storage clearing or settings changes required. [Production](https://fovyn-plum.vercel.app/) is READY at commit `efe92f00d0135735e156c316409573a1d67196d9`, deployment `dpl_7F8WdskqonoGLcbYvPWz7tUtNDSE`. Live sign-in rendered; read-only account metadata confirms the personal account exists, is confirmed and has signed in previously. Current phone/account session acceptance is not newly verified; no credentials requested. No error/fatal groups returned in the scoped runtime log check. The release passed 654 tests (14 environment-dependent skips); no claim of physical acceptance from synthetic tests.

## Operational review

| Area | Evidence / outstanding gate |
| --- | --- |
| V2.3 authoritative records, Weekly/Goals/Log | Deployed and regression-verified; configured goal bindings derive from actual source; ambiguous legacy overlap remains reviewable. Confirm actual normal-use cross-module totals. |
| V2.4 UI, growing-F, navigation | Deployed, live branded sign-in, synthetic 393/360 px checks; configurable shortcuts are account/context-scoped device-local. Physical Back, keyboard, system-bar appearance and latency pending. |
| Training/PBs | Existing logger, gym history, templates and variation-specific PBs preserved; normal workout/PB confirmation pending. |
| Nutrition | Existing diary, search and planned/consumed; synthetic manual barcode fallback tested; physical barcode camera/provider availability pending. |
| Reading | Library and discovery retained; synthetic reading capture updates canonical record and Weekly; live provider/account workflow pending. |
| V2.5 Quick Capture, timers, recent activities | Regression-verified routing, scoped local timer recovery, duplicate prevention and supported Undo. Finish still requires Save; phone suspension/reopening pending. |
| V2.6 Planning/recurrence | Synthetic plan → actual completion, Weekly total and skip-one-occurrence verified; ordinary personal use pending. Google unconfigured, native Planning independent. |
| Health Connect | V2.2.4 manual sync confirmed previously by Adam; repeat/background and permission/session lifecycle pending. No native/writer or health calculation changes in V2.3–V2.6. |

## Weekend — normal usage only

1. Open Fovyn; close/reopen when convenient and notice whether sign-in persists.
2. View Today and Weekly; check that the numbers look sensible.
3. Log your usual gym workout; check the relevant Personal Bests.
4. Record meals using search or a barcode when you have a packaged food.
5. Record actual reading time; use a timer if helpful (finish and save).
6. Use Quick Capture for a real activity such as piano or mobility.
7. Plan a genuine activity, then complete it through capture or Training when it occurs. Planned does not mean completed.
8. Check Weekly, linked Goals and Log once, looking for missing or double-counted activity.
9. Review Health Connect steps, energy, exercise and sleep as normal; do not change either writer's settings. Compare the actual records shared through Health Connect, not assumptions about Samsung Health exports.

Report only friction or errors: **screenshot + what you tried + what happened**. For example, “Weekly: logged actual reading, but the time did not increase.” Add device model/time if convenient. Avoid screenshots containing passwords or private codes. No need to deliberately deny permissions, sign out, create fake activities or force a sync to test.

## Data safety and rollback

- Both deployed V2.6 migrations recorded remotely (`20261204075629` v26_calendar_google and `20261204075731` v26_planned_activity_schedules); local migration filenames differ in timestamps, names match. Read-only handover recheck: 25/25 audited existing tables have identical counts and fingerprints to pre-release. These include personal activity, health imports and manual overrides; this is preservation evidence, not a database backup.
- The shared Supabase backend has logical Real/Test isolation, not a physically separate database. Read-only owner audit found 27 `is_test=true` rows in 17 of 80 owner/provenance tables. These are retained Test Mode data, not V2.6 production QA writes. Key record and schedule tables have restrictive data-context RLS. No new test fixtures were created during handover. Do not claim the underlying account is entirely fixture-free; use Real mode, verify actual visibility on phone, review separate cleanup only with approval. No historical data deleted.
- The previous V2.5 deployment `dpl_9hp3DGE2fPsQps6ZdPkyAU2PESdk` at `67c2eb32469cf33bb2f3327435bbad64536eed64` is still READY. In a necessary critical web incident, record scope and current data counts, use the existing Vercel rollback to the known-good compatible release with authorisation as needed, verify alias/HTTP and affected flow; preserve new additive schedule tables and linked records. A rollback may temporarily hide Planning UI; it must not erase plans or actual records. Re-promote corrected web release only after verification. Do not use Git destructive reset or reverse migrations.
- Database restore availability/retention and actual restore exercise have not been independently verified; no promise of recovery point or restore time. If data loss suspected, stop affected actions, preserve evidence, inspect existing Supabase backup/restore options and obtain explicit approval before any restore or deletion. Do not restore the whole shared project merely to correct an individual record. See [environment and migration policy](development-environments.md).
- Health: keep currently configured single writer unchanged; prior approved V2.2.4 trial remains the baseline. Do not enable a second phone/companion writer, retire the companion or alter source permissions, step/calorie/cycling math, workout IDs, manual overrides or attribution. Existing Health Connect limitations: source export coverage varies; legacy zero fallback for unavailable aggregates does not prove inactivity. No changes to ingestion. [Coexistence and detailed acceptance](android-health-v22-coexistence.md).

## Google Calendar — separate acceptance, not a weekend blocker

No live account connection or production OAuth credentials configured. To activate later, administrator enables Calendar API in Google Cloud, configures consent and test users/publishing/verification as applicable, creates OAuth Web application client, sets exact redirect URI `https://fovyn-plum.vercel.app/api/calendar-callback`, authorizes only `https://www.googleapis.com/auth/calendar.readonly`. In Vercel secure server variables configure `FOVYN_GOOGLE_CLIENT_ID`, `FOVYN_GOOGLE_CLIENT_SECRET`, stable deployment-specific 32-byte base64 `FOVYN_GOOGLE_TOKEN_KEY`, `FOVYN_GOOGLE_REDIRECT_URI`, `FOVYN_GOOGLE_ENABLED=true` after configuration, plus existing `FOVYN_ENVIRONMENT=alpha`, Supabase server URL/publishable key and server-only `SUPABASE_SECRET_KEY` or existing `SUPABASE_SERVICE_ROLE_KEY`. Separate Development credentials. Never put secrets in client env, repository or chat. Redeploy only with approved configuration; then Planning → Google Calendar → Connect → Continue in Google (system browser), consent, return/refresh, select calendars, verify actual event read/availability, refresh/revoke/disconnect. No write scope, no calendar modification. Full [setup details](v26-google-calendar.md). Availability remains unknown until connected; native Planning works without it.

## Freeze

No V2.7, schema, app feature implementation, design changes, paid AI or native/config changes. All weekend feedback enters one [V2.6.1 backlog](fovyn-v2-programme.md#v261-stabilisation--weekend-acceptance-and-correction-backlog); triage after Adam reviews results. Only safe necessary critical incident corrections can interrupt freeze. Known deferred items and untested device functionality are distinct from confirmed defects. No new production deployment from this documentation-only handover.
