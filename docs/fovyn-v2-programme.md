# Fovyn V2 programme register

Baseline: V1.10, commit `82c7480c1d68c99fca020c850a1140d91850f44c`.

| Workstream | Branch | Scope |
| --- | --- | --- |
| Nutrition | v2-nutrition | Food lookup, portions, personal foods, recipes and diary integration |
| Barcode | v2-barcode | Camera/manual EAN/UPC and product lookup |
| AI | v2-ai | Meal photography and weekly screenshot extraction; paid activation gated |
| Training | v2-exercise | Reference catalogue, movement/variation mapping and personal selection |
| Reading | v2-reading | Live book discovery, editions, deduplication and manual fallback |
| QA | Lead integration | Tests, security, shared database compatibility and release |

Provider principle: query maintained catalogues on demand; save chosen records and immutable nutrition snapshots. Keep personal records available without external providers. Use licensed local reference metadata only where a reliable live catalogue is impractical.

Release gates: merge isolated work into Development; run tests/build; review additive migrations and test-mode RLS; verify Development and prior Alpha compatibility; release only verified functionality. No paid AI activation without Adam's approval. The shared Supabase backend is not an isolated test environment.

## Release register and non-AI roadmap — 3 December 2026

| Release | Scope | Status / gate |
| --- | --- | --- |
| V2.0 | Reference food, book and exercise catalogues; unified nutrition diary; extended nutrition migration | Deployed |
| V2.1 | Personal Bests, e1RM and variation-specific strength progression | Deployed |
| V2.2 | Unified Android candidate, native Health Connect and barcode scanner, secure shared auth, machine-variation classification | V2.2.4 controlled single-writer trial; Adam confirmed manual sync; repeat/background and full device acceptance outstanding |
| V2.3 | Single-source-of-truth integration | Web deployed 4 December 2026; authenticated personal-device acceptance pending |
| V2.4 | UI/UX, navigation and performance overhaul | Web production READY; physical Samsung acceptance outstanding |
| V2.5 | Universal Quick Capture | Web production READY, data preservation verified; physical Samsung acceptance outstanding |
| V2.6 | Calendar, planning and connected weekly scheduling | Core web production READY; Google OAuth configuration/consent and physical Samsung acceptance outstanding |
| V2.6.1 | Stabilisation | Weekend 5–6 December normal-use acceptance; Adam explicitly authorised targeted historical workout entry; all unrelated feature work remains frozen |

### V2.2 — release evidence and remaining device gate

- Production web commit: `f75e53561b09adb9d114f50207b119517e9928fa`.
- [Signed Android candidate release](https://github.com/adamonelife/fovyn/releases/tag/fovyn-unified-candidate-v2.2.0), package `com.fovyn.app`, version 2.2.0, versionCode 200003; [CI run 47043927040](https://github.com/adamonelife/fovyn/actions/runs/47043927040).
- Android APK SHA-256: `a03eddcd4eb150b19f6bddd3b5efd3fbf80e54a51065fc6b31ac9e71e02398eb`.
- Web regression: 467 passed, 14 environment-dependent skipped; 10 standalone barcode tests passed. Both companion and unified Android build/test tasks and permanent certificate checks succeeded. No production ingestion or database migration changes.
- Physical Samsung and emulator runtime verification remain outstanding. Follow [the staged device acceptance checklist](android-unified-v22.md). Install alongside the existing companion; keep unified uploads/background sync disabled. Verify login, navigation, native barcode camera, Health Connect permissions and read-only sync readiness, then obtain Adam's separate approval before a controlled single-writer upload trial or companion retirement.

### V2.2.1 — corrective candidate

- [Signed corrective APK release](https://github.com/adamonelife/fovyn/releases/tag/fovyn-unified-candidate-v2.2.1), package `com.fovyn.app`, version 2.2.1, commit `d6be927a5740c5e88ad96482db0300a9af8271ca`.
- APK SHA-256: `52067b82d7f27e762324d9181f413a8f75c56a701219565b02f1a10c7b4dd7e8`.
- Startup deadlines, retry and renderer recovery; read-only per-category health diagnostics; unified upload activation hard-disabled. No database or ingestion changes.
- 473 regression tests passed, 14 skipped; 10 barcode tests passed; signed build and permanent certificate/update compatibility checks passed ([CI](https://github.com/adamonelife/fovyn/actions/runs/47046649789)). Emulator could not boot ([runtime CI](https://github.com/adamonelife/fovyn/actions/runs/47046649708)); no Android application runtime result was obtained.
- Mandatory device gate: install over V2.2.0; verify cold/warm startup, login and logout, navigation, barcode camera, permission status and Check Data category results. Keep original companion running and unified uploads disabled. V2.3 remains paused until the launch and read-only workflow pass on Samsung.

### V2.2.2 — read-only Samsung device-testing candidate

- V2.2.1 failed physical Samsung startup with the React session-restoration error; the exact device exception is still unknown. Confirmed SDK/adapter defect: Supabase auth also accesses the `-user` storage key, which the old native allowlist did not support. Native storage previously also suppressed decryption exceptions. Corrected both, along with bridge lifecycle races and bounded, explicit secure sign-in recovery.
- Native Health controls are hidden until the authenticated web UI is ready; Account and Weekly now distinguish local read-only checks from the existing companion's uploads. No database/ingestion changes or AI activation.
- Candidate commit `5571cc61db917b412cd266e585b7140768d3b760`: 479 web tests passed, 14 skipped, 10 barcode tests passed, and production web build passed. [Signed candidate CI](https://github.com/adamonelife/fovyn/actions/runs/47054648747) passed companion and unified Android build/tests, permanent signing and update identity verification. Adam approved frontend promotion and device-test publication on 3 December 2026. Production deployment `dpl_25mf5NRhKUMgeWB5rLoMqu84Jnsv` is READY at the existing alias (HTTP 200). [Published signed APK prerelease](https://github.com/adamonelife/fovyn/releases/tag/fovyn-unified-candidate-v2.2.2); GitHub asset digest matches local APK SHA-256 `e464ae0e98d184b684614bddbeac724ada1c4917dc4aa98b0ecf4a7c2712732b`. Separate [baseline emulator](https://github.com/adamonelife/fovyn/actions/runs/47053791357) and [candidate emulator](https://github.com/adamonelife/fovyn/actions/runs/47054638530) did not establish runtime acceptance.
- Initial baseline and candidate Android 15 software emulators successfully booted, but both exceeded the 60-second APK install deadline before app launch. CI-only timeouts were extended without changing app deadlines. Revised [baseline run](https://github.com/adamonelife/fovyn/actions/runs/47056548446) failed before app launch when the emulator's Android settings service returned a broken pipe. The revised [candidate run](https://github.com/adamonelife/fovyn/actions/runs/47056570075) installed and launched the Activity but Android Settings became unresponsive, UiAutomation repeatedly timed out, and WebView renderer crashed before any auth-bridge diagnostic. No login/home was verified; Samsung root cause remains unconfirmed. Do not repeat the same unstable TCG runner without a materially different runtime environment. Next gate: actual Samsung acceptance using the published candidate (install over V2.2.1; no clearing data), including cold/warm launch, login persistence, navigation, permissions and read-only Check Data. Keep unified uploads disabled and original companion running. V2.3 remains paused.

### V2.2.3 — Samsung lease diagnostic correction

- Physical V2.2.2 test reached the login page, but sign-in failed with `lease_unavailable`. The native bridge passed a JSON-deserialized lease string to `Mutex.holdsLock`/`unlock`, which compare owner identity, not equal string content. The fix validates the wire token by value and uses the original in-process owner for mutex access/release; stale/wrong tokens still fail closed. Added actual Kotlin mutex/JSON round-trip regression coverage.
- Native-only correction `350a459`; [signed candidate build](https://github.com/adamonelife/fovyn/actions/runs/47061936946) passed companion and unified tests, permanent signing and upgrade identity verification. [V2.2.3 prerelease published](https://github.com/adamonelife/fovyn/releases/tag/fovyn-unified-candidate-v2.2.3); local and GitHub APK digest verified: `a19d829193668d34d9d6ee3c37d3c052d23ce3c8c2a0ec3b3f9f7942102435fb`. No production frontend or backend change required. Physical sign-in/session persistence and read-only Health Connect remain mandatory; unchanged upload prohibition and original companion.

### V2.2.4 — controlled single-writer trial

- Physical V2.2.3 test confirmed login, Weekly navigation and read-only records in six of seven Health Connect categories. Adam approved the controlled writer transition and confirmed signing out the old companion on 3 December; reconfirm it remains signed out before opting in.
- [V2.2.4 signed prerelease](https://github.com/adamonelife/fovyn/releases/tag/fovyn-unified-candidate-v2.2.4), commit `e4ebfd1344a750b1d79d5f43cfe3106d721b58f7`; [build and publication](https://github.com/adamonelife/fovyn/actions/runs/47244392211) passed native tests, permanent signing and upgrade identity checks. APK digest `550e1a6f78d39a68f244388cf219e5e06de6d34319748d8bf584403123533c06`.
- Uploads remain off until a fresh session-scoped explicit opt-in. Initial manual upload fails closed if prior exercise/sleep identifiers or populated daily/heart-rate coverage are missing. Automatic sync requires a successful manual sync and a separate explicit enable action. No database migrations or frontend promotion. Keep companion installed; never run both writers. Physical first upload, Weekly reconciliation, repeat sync and background acceptance remain outstanding; V2.3 remains paused.

### V2.3 — single-source-of-truth integration (agreed)

Unify cross-module data contracts and derived summaries so each real activity or record has one authoritative source, stable identity and explicit provenance. Review Training, Weekly, Health Connect, Nutrition, Recovery, Goals, Reading, Finance and personal activity relationships; ensure summaries reference canonical records rather than creating competing copies. Preserve manual corrections, measured versus estimated values, existing IDs, historical snapshots and user-scoped/Test Mode isolation. Audit duplicate/overlap cases and define acceptance tests before any implementation. Use additive changes only when necessary; do not redesign presentation in this milestone.

Entry gate: V2.2.4 manual sync confirmed working by Adam; background/device verification remains separately outstanding. V2.3 is explicitly authorised. No Android ingestion, writer activation, calorie calculations or manual override changes within this milestone. Workstreams use Development and synthetic fixtures first, with shared production schema changes restricted to reviewed additive migrations.

Permanent principle: **The more capable Fovyn becomes, the less effort it should require from the user.** Enter once. Use everywhere. Authoritative module records remain canonical; Weekly, Log and Goals derive progress from those records. Avoid duplicate trackers, infer no unrecorded activity, preserve all history, and keep stable per-user source identity and timezone.

Release evidence (4 December 2026): [integration map](v23-integration-map.md); production commit `ce21f0de9282ac710de8d15bfd5d1e377f8d308c`; Vercel deployment `dpl_4zBC5nCDQiyN1fEfbJ563JiyPrQj` Ready, production alias HTTP 200. Full regression suite: 518 passing, 14 skipped (local authenticated integration environment unavailable); production build passed. Additive `goal_activity_bindings` migration recorded in production; all 18 audited tables retained identical original-column counts and fingerprints. Existing RLS retained, new goal RPC is invoker-scoped and not executable by anonymous users. No native changes, no APK replacement, no new ingestion activation or AI. Explicit automatic goal bindings are opt-in (existing goal definitions and contribution history retained); ambiguous historical overlaps remain reviewable, not silently merged. Browser shell and synthetic database tests are not personal authenticated workflow or real-device acceptance. V2.4 audit should address mobile navigation, legacy source ambiguity, long-history navigation and initial JS bundle size.

### V2.4 — UI/UX, navigation and performance overhaul (agreed)

Following the V2.3 canonical-data foundation, review the full mobile-first experience: information architecture, navigation, daily/weekly flows, quick logging, consistent controls, accessible layouts, loading/offline/error states and performance. Preserve the proven Training logger and working module capabilities. Verify Samsung-sized viewports and actual device behaviour, and use measured performance baselines before introducing architectural changes.

Phase A (4 December 2026): [audit, design system and acceptance plan](v24-design-audit.md); [revised design proposal](v24-screen-proposals.html) with identity sheet, six primary mobile screens, authentication, desktop navigation and startup visual examples, populated/empty states and configurable shortcut demo. Five parallel specialist audits plus live sign-in inspection, synthetic query measurements and disposable route-splitting build. Initial compressed JS including preloads: 293.2 kB baseline; 165.0 kB experimental (not released). Proposed five-position navigation: Today / three unique account-scoped shortcuts (Training, Nutrition, Reading by default) / More. Consolidate Log capture without removing domain actions.

Adam's branding feedback accepted; [brand audit and revision](v24-brand-audit.md) anchors the design to the existing approved transparent growing-F, Georgia wordmark treatment, Manrope, Grow More Good Days tagline and established charcoal, warm-stone, forest-green, moss and lime identity. The final transparent mark has no white tile, visually about 47px at Today; authentication and onboarding use full branding. Source images unchanged. Adam authorised implementation following this correction. Phase B: compact Today/Weekly/Training/Nutrition/Reading and supporting modules, five owner-scoped configurable shortcuts, single Log action, shared accessible sheets, lazy routes and scoped queries. Active workout logger retains its proven warm-stone layout. No DB migration, native ingestion/writer change, paid AI, Canopy/Forest activation or APK. Physical Samsung and signed-in production workflow acceptance remain explicit evidence gates. See [release verification](v24-release-report.md).

### V2.5 — Universal Quick Capture

Adam authorised V2.5 web implementation and verified production release. Today, Weekly, Reading, General Log and More (desktop rail as well) open the same lazy compact capture sheet. Existing Training and Nutrition route to their specialized workflows. Canonical Reading/general/rehab/cardio/hobby/tracker records retain their original identities and derived Goals/Weekly/Log links; no new independent counters. User-scope and Real/Test separation; source-configuration validation, stable retry identifier, explicit potential health overlap review, confirmation, supported Undo, retrospective dates and timestamp-based recoverable timers. Actual recent/frequent metadata is bounded, optional shortcuts and timer drafts remain device-local and account/context-scoped. Voice research: Android on-device availability and microphone bridge would require a separate native review; no paid AI, no native changes. No new DB migration. See [verification and comparisons](v25-qa.md) and [release report](v25-release-report.md).

### V2.6 — Calendar and planning

Planning now includes daily/weekly schedules, recurring intent with sparse occurrence exceptions, one-occurrence rescheduling, separate actual/scheduled/remaining weekly targets, Today preview and canonical Quick Capture/Training completion links. Existing Goals & tasks and Programme are preserved. Read-only Google Calendar adapter is gated until secure OAuth setup and explicit user consent; availability remains unknown until selected calendar coverage is confirmed. No calendar writes, automatic rescheduling, paid AI, native changes or health writer changes. See [calendar configuration](v26-google-calendar.md), [QA and weekend Samsung checklist](v26-qa.md) and [release report](v26-release-report.md).

Production evidence (4 December 2026): commit `efe92f00d0135735e156c316409573a1d67196d9`, Vercel `dpl_7F8WdskqonoGLcbYvPWz7tUtNDSE` READY, existing production alias HTTP 200. Full tests 654 passed, 14 skipped. Both additive migrations applied; 25/25 audited existing tables have unchanged counts and fingerprints after deployment. Synthetic mobile completion and recurrence workflows pass; Google remains unconfigured and physical acceptance remains separate. V2.7 not started; weekend Samsung review next.

### V2.6.1 Stabilisation — weekend acceptance and correction backlog

Freeze established 4 December 2026 (Bali time). Original baseline `efe92f00d0135735e156c316409573a1d67196d9`; after explicitly authorised S-002 the baseline is `8834363e6221ce48f596f33963a97de71fac3957` on `main`. No unrelated feature work, schema changes, APK/writer changes, AI activation or redesign. Only safe, necessary critical production incident fixes may interrupt the freeze unless Adam explicitly authorises another targeted exception. V2.7 is blocked until Adam has reviewed the weekend results and verified corrections. [Handover, recovery and short weekend checklist](v26-stabilisation-handover.md). [Detailed existing acceptance evidence](v26-qa.md).

Severity: **Critical** = data loss, wrong calculations, security, or unusable core; **High** = broken common workflow or serious Android usability; **Medium** = awkward interactions or non-critical layout/defect; **Low** = cosmetic/optional refinement. The backlog below records evidence, not speculative bugs. IDs remain stable; acceptance checks and deferred features are not counted as open defects.

| ID / severity | Module / description | Reproduction | Expected | Actual / evidence | Status | Fix verification |
| --- | --- | --- | --- | --- | --- | --- |
| Critical | No confirmed open critical defect | — | — | No new incident confirmed in handover | Empty | — |
| High | No confirmed open high defect | — | — | Physical acceptance still pending; see gates below | Empty | — |
| Medium S-001 | Data hygiene: legacy Test Mode records under personal owner | Read-only count of owner-scoped `is_test=true` rows | No weekend fixtures in normal Real mode; separately identify any retained test history | 27 test-marked rows across 17 tables in shared backend; sampled main record tables have restrictive context policies; no V2.6 production test writes | Existing isolated test data; retain during freeze; review cleanup only with explicit approval | Confirm Real mode excludes test rows on phone; if cleanup later approved, verify scoped before/after counts and real fingerprints |
| Low | No confirmed open low defect | — | — | Await actual feedback | Empty | — |

**Known historical defects, not currently open:** V2.2.1 session restore and V2.2.2 `lease_unavailable` startup/sign-in corrected in successive signed candidates (V2.2.3 Kotlin owner-token fix; actual Samsung sign-in/read-only confirmed). V2.2.4 manual sync subsequently confirmed by Adam. Reopen only on a reproduced regression; current full weekend authentication and repeat/background sync gates remain pending. Historical issues and exact APK links are retained above.

**Acceptance gates, not defects:** Samsung cold/warm launch and session persistence, navigation/back/IME, ordinary workout/PBs and food barcode with physical camera, Reading/Quick Capture/timer suspension, Planning/recurrence and linked Weekly/Goals/Log, actual-device latency; Health Connect repeat sync, background scheduling, permission/network/session recovery, unchanged source attribution and overrides. Google OAuth live consent/refresh/revoke remains a configuration dependency. Unknown Health Connect coverage/legacy aggregate zero fallback is a documented limitation, not a newly reproduced calculation regression; do not change calculations during freeze. Voice capture, reliable background reminders, paid AI and additional commercial food provider access are deferred, not bugs.

**Intake:** screenshot + what Adam tried + what happened; device/time only if easily available. Assign stable ID, affected module, reproducible steps, expected/actual, severity, status and verification. Review after weekend in one correction programme; confirm defects before fixing; keep feature suggestions separate. Critical incidents alone may interrupt freeze if safe and necessary. Re-test each confirmed fix in disposable fixtures and affected real workflow; compare real-data fingerprints, deploy only reviewed correction, record actual Samsung acceptance separately. Do not automatically reset accounts/storage, delete test history, alter Health Connect writer state or roll back database migrations.

**Explicitly authorised narrow exception S-002 — Training historical workout entry (4 December):** Existing manual editor already supports past dates, gym, variations, sets and direct finish; no live timer starts automatically. Missing explicit time and pre-save duplicate review. Added `Log past workout` in existing Training landing, optional actual local time and type/variant, blank actual sets and no rest timer, conservative same-day Training/strength import review, direct completed save and date/time-only correction preserving children. Existing live logger unchanged, no migration or APK. Chronological PB/Weekly/Log/bound Goal facts use saved date and supplied time; no guessed time or Health Connect write. [Verification and Android instructions](v261-historical-workouts.md). Status: production READY, HTTP 200, 661 passing tests, 14 skipped; 25/25 audited existing tables unchanged. Physical Samsung acceptance pending. V2.7 remains frozen.

### Subsequent milestones (agreed; not started)

| Milestone | Scope |
| --- | --- |
| V2.7 | Recovery and health insights |
| V2.8 | Finance improvements |
| V2.9 | Long-term goals and personal projects |
| V2.10 | Social activities |
| V2.11 | iOS and Apple HealthKit |
| V2.12 | Multi-user readiness |
| V2.13 | Friends, groups and shared challenges |
| V2.14 | Personal and group Canopy |
| V2.15 | Invite-only beta |
| V3.0 | Public-launch readiness and optional paid AI |

Cross-cutting gates: Samsung background acceptance and companion retirement require separate evidence/approval; Indonesian nutrition providers require approved terms/costs; preserve accessibility, data isolation and recovery. Paid AI remains disabled until separately approved. Archived Forest/Trees and Canopy stay reversible and inactive until their approved roadmap stages. V2.4 and later implementation remain out of scope for V2.3.
