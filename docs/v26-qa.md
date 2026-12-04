# V2.6 planning verification and Samsung acceptance checklist

4 December 2026 • Existing V2.4 visual language, V2.5 Quick Capture, and V2.3 authoritative activity facts remain the baseline. All automated cases use synthetic fixtures/disposable local databases, not Adam's personal records.

## Architecture and safety acceptance

- Existing `tasks`/`goal_milestones` and their owner-scoped RPC continue to own the goal-task programme. Tasks require an existing goal; activities without a goal need distinct schedule-intent rows inside the same planning domain. Neither scheduled intent nor occurrence/series metadata becomes an activity-history source or changes measured Goal/Weekly totals.
- An occurrence represents an original intended local day within a series. A one-occurrence reschedule changes that occurrence's scheduled day/time only, never the series identity or all future activities. Keep future recurrence virtual; persist sparse exceptions, status and actual links only.
- `Completed` requires a readable original authoritative record of the correct owner/context. One actual source record can satisfy at most one planned occurrence. A lost response/retry must not write another actual row or count it twice. A linked source subsequently removed or moved must no longer count as a completed occurrence for the original day; actual history/Goals remain authoritative.
- Owner-scope and Real/Test separation apply to both schedule intents and actual records; no anonymous access or unauthorized cross-user updates. Verify current authenticated owner and test context before any write. Historical records are preserved; migration must be additive and compatible with the previous web release.
- Google connection must be user-authorized, read-only, owner-scoped, with server-side credentials and short-lived state; no automatic calendar mutation, no event-content retention beyond immediate response, no provider credential exposed to client. Unconfigured, revoked, or failed retrieval must report unavailable, never claim a free day. Busy/free handling uses actual retrieved intervals and explicitly selected calendars only.
- No Health Connect uploads, ingestion, energy accounting, companion retirement, AI, native changes, or new costs.

## Verification matrix

| Area | Required evidence | Test scope |
|---|---|---|
| Schedule/create/display | Planned Reading, Piano, Gym and mobility display on chosen local day/week; do not increase actual progress | Synthetic domain and SQL fixture, browser check |
| Daily/week navigation | Local date range; Monday-week boundary; exact original day identity | Synthetic domain/browser |
| Recurrence | Daily/weekly/weekday expansion bounded by visible window; no mass writes | Domain/SQL fixture |
| Reschedule | Single occurrence moved within or outside week; suppress old slot but preserve unaffected series | Domain/SQL fixture |
| Completion | Canonical reading and saved Training record link; planned count excluded; actual counted once in Log/Weekly/Goals | Synthetic integration and SQL fixture |
| Ambiguous/duplicate | Explicit choice when multiple same-day candidates; exact retry cannot duplicate or overwrite original source | Linkage tests, SQL uniqueness and regression |
| Cancel/skip | Excluded from scheduled demand and actual totals; preserve history | Domain/SQL fixture |
| Time zones | Correct user-local dates, DST/clock gaps handled conservatively | Domain/clock tests |
| Calendar | Selected scopes/calendars, all-day/timed/recurring busy and free, overlap merging; offline/revoked/unknown state honest | Mocked OAuth/API and pure calendar tests; authorized live acceptance separate |
| Security | RLS role grants, owner/context isolation, existing original source and scoped links; no secret exposure | Disposable PostgreSQL migration + mocked authorization |
| Preservation | Old tasks/goal/actual source fingerprint unchanged by migration; compare read-only hosted before/after counts/fingerprints with concurrent real sync considered separately | Local SQL + coordinator hosted audit |
| Performance | Planning route remains lazy; no full calendar payload on startup; bounded schedule range, incremental queries | Build/script + synthetic tests, browser/device separately |

## Isolated QA evidence

`FOVYN_PGLITE_MODULE_PATH=/tmp/fovyn-v2-pglite/node_modules/@electric-sql/pglite/dist/index.js npx vitest run src/plannedScheduleIntegration.test.ts` passed **16/16** targeted cases on 4 December 2026. Seven deterministic domain cases cover recurrence, original-day rescheduling, actual/scheduled/remaining measurement separation, overlap union and uncertain availability, DST gap, source reconciliation predicates and conservative completion matching (amount/time ambiguity, retry and explicit choice). Nine SQL cases replay both V2.6 migrations against the existing Planning and Weekly/Reading migrations and narrow synthetic source scaffolds in a disposable local PGlite database. They verify the pre/post task/goal fingerprint, old My Plan compatibility, real/test and owner isolation (including ordinary role), no anonymous access, server-only encrypted Google connection storage, sparse exceptions, source/category/date/status validation and one-to-one source linkage, source correction/removal behavior and explicit synthetic test cleanup preserving real/foreign data. No hosted SQL or actual credentials in this suite. Live Google consent/authorization, phone keyboard, motion, session and network acceptance remain separate from mock/domain checks. Final full-suite and measured production bundle evidence belongs in the release report.

## Weekend Samsung checklist (manual, use genuine activities; no test-only mutation of personal history)

| Workflow | What to verify |
|---|---|
| Startup and session | Cold start, reopen, background/return. No stuck loading, sign-in error, or loss of session. Existing Android APK unchanged unless specifically necessary. |
| Today | Compact branding and correct current day; data unavailable not represented as zero; useful daily actions. |
| Navigation | Five positions, More access to Planning/Goals/Log, configurable shortcut, Android Back and keyboard handling; no clipped content. |
| Weekly | Actual vs scheduled vs still-to-schedule separate; schedule a legitimate remaining activity and re-open. Confirm actual unchanged until completed. |
| Training | Start a normal workout, log legitimate sets; preserve gym/PBs; don't count unsaved draft. If scheduled, verify actual completion association. |
| Personal Bests | Correct prior variation performance/new PB from legitimate completed sets; no synthetic records. |
| Nutrition | Existing daily diary, food search, serving, barcode on physical camera, plan vs consumed. |
| Reading | Existing books/search and actual reading, current-book selection, correct elapsed time. |
| Quick Capture | Log a real reading or piano activity once; compare underlying record, Log, Weekly and linked Goal. Try legitimate separate activity if multiple plans remain, review ambiguity. |
| Timer | Start during real reading/study; background for several minutes; pause/reopen/resume/finish. Review elapsed time and confirm Save once. |
| Planning | Day/week and date navigation, schedule/reschedule one occurrence from a real series, start/skip/cancel appropriately, check routine remains unchanged. |
| Calendar | Only after configuring and deliberately authorizing Google: select a calendar, refresh, verify recurring/all-day events and conflicts, revoke/disconnect. Never modify source calendar events. |
| Goals | Confirm target progresses only when the authoritative activity is actually saved; manual goals still work. |
| Health Connect | Existing approved setup and controls, last sync, permission check; measured steps distinct from cycling credit and calorie categories unchanged. Do not enable another writer or retire companion. |
| Persistence and corrections | Reopen application; verify plan/activity status and historic dates, no duplicate entries. Correct genuine erroneous record in its source only. |

For each defect record device model, app version, approximate local time, exact steps, expected/observed result, and screenshot if safe. Distinguish existing known limits (no physical Samsung acceptance yet, Google consent/config unavailable until provided, native OS notification/keyboard conditions untested) from a newly reproducible defect. No claim of phone, live Google Calendar or production-authenticated workflow acceptance from mocks.
