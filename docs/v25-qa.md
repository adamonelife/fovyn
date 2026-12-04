# V2.5 Quick Capture – verification checklist and comparison

4 December 2026 (Asia/Makassar). This is a release verification checklist, not evidence of physical-device acceptance. Do not edit a real personal activity to exercise these cases. Use an isolated synthetic backend, mock repositories, or disposable PGlite and the existing authorization tests.

## V2.4 comparison (source-audited, minimum user actions)

Counts assume the corresponding landing page is already loaded, a configured activity exists, and defaults are accepted. A navigation or activation is one tap; typed values and keyboard dismissal are not counted. They are workflow-code observations, not handset timing measurements.

| Workflow and start | V2.4 minimum | V2.5 target |
|---|---:|---:|
| Today → 30 minutes reading | Reading → Log Reading → +30m = 3 | Today Reading → Save = 2 (default or recent amount); universal Capture → Reading → Save = 3 |
| Weekly → 30 minutes reading | contextual +30m = 1 | contextual +30m → Save = 2, one extra confirmation to allow checking date, book, and source consistently |
| General Log → reading | Log activity → Log reading → Log Reading → preset = 4 | Capture → Reading → Save = 3 |
| Today → piano | Log activity → configured tracker → recorder → Save (4); absent configuration, navigate to Weekly → preset | Capture → Piano → preset/save = 3–4 |
| Weekly → backdated entry | contextual + → input date/time → Save = 3+ | contextual Capture → Yesterday/custom → Save (3+) |
| Today → detailed workout / nutrition | module action → existing specialized workflow | retain current detailed workflows; capture routes into them and creates no placeholder record |

## Synthetic acceptance matrix

| Scenario | Required observation |
|---|---|
| Reading 30 minutes and audiobook 45 minutes | Same `weekly_activity_entries` source used by Reading history; no copied second record; valid optional book ID |
| Piano / custom activity with explicit binding | Save to selected existing authoritative hobby/metric/cardio identity, preserving units and category; ambiguous or stale bindings fail closed |
| Mobility | Real rehab training record; no phantom set, no legacy counter; overlap review before commit where appropriate |
| Walking/cycling or general exercise | Canonical activity record; optional measured km; don't change Health Connect summaries or cycling-equivalent steps |
| Social / count-only | A real activity occasion; no invented time or calories |
| Backdate Sunday 23:59 local vs Monday 00:00 | Correct historic Weekly, Reading and Goals period with configured timezone, not device zone; original stable identifier remains |
| Source record edit/delete | Derived Weekly totals, Log and Goal progress update from the same identity; user sees reliable outcome |
| Save double tap, uncertain response and retry | One record per client-generated ID, no duplicate records or overwrite of unrelated historical entry; explicit Repeat Last uses a fresh ID |
| Foreign owner/test mode | Owner and data-context filters/server policies, separate favourites and timer preferences; never surface another account's data |
| Recent or favourite | Actual fixture history only; preserve category and measurement details, use now by default; no hidden synthetic records |
| Pause/resume, suspension, reopen | Timestamp math independent of JS interval; scoped timer recovery; no automatic submission; interrupted storage/error guidance |
| Imported overlap | Candidate explicitly reviewed, not silently merged/deleted; manual overrides/steps/calories remain untouched |
| Training/Nutrition capture | Delegation to existing specialized workflows; counts only saved Training session or consumed food, not opened/draft/planned item |

## Mobile browser verification

Use a synthetic signed-in fixture at 360 × 800 and 393 × 852 viewport sizes, plus desktop. Exercise Today, Weekly, General Log, module capture buttons and More/directory. Verify 44px touch targets where appropriate, preserved five-position navigation, one dialog only, visible save/error/undo and contextual backdated entry, no horizontal overflow, safe-area spacing, keyboard/focus/Back/Escape and return to origin on close. Use real backend fixture only when explicitly scoped to isolated test data. Browser emulation cannot verify the Samsung IME, screen reader, native Health Connect runtime or actual Android suspension performance.

## Performance guardrails

V2.4 production build baseline: 176,007 bytes initial gzipped JS and 39,530 bytes initial gzipped CSS (all linked HTML/modulepreload assets, measured by `scripts/measure-bundle.mjs`). Existing budgets: 200,000 and 40,000 bytes. The CSS budget has only 470 bytes headroom, so Quick Capture styles must remain deferred or split. Keep the sheet lazy loaded; recent activity and options queries must be owner-scoped, bounded, and on demand rather than Home's initial load. Keep query instrumentation distinct from simulated network timing; measure open/select/save in synthetic browser if available and report actual platform/device latency as unverified. Regression tests around V2.4 query counts and bundle budgets must pass.

## Automated fixture evidence

`src/quickCaptureIntegration.test.ts` runs the actual capture routing and existing downstream read/projection repositories with a synthetic in-memory Supabase facade and isolated owner/test-context rows. Nine cases pass, including canonical Reading/piano/custom records and goal sums, one rehab session, social count and learning durations, local-week boundary, stale historical binding, cross-owner/context rejection, imported overlap/override preservation, and recent/repeat metadata. It verifies three table reads for configuration, five table reads for empty recent suggestions (at most nine populated), three table operations for Reading save with an associated book (one insertion), and a one-read/no-write idempotent retry. Those are fixture query counts, excluding authentication and subsequent normal view refresh, not remote timing. No production credentials were used. Existing V2.3/4 cross-module, projection, query perf, Training, Nutrition and Health subset passed 41/41; full suite and build are separate release gates.

## Deployment gate

Run all automated tests (including available disposable PGlite cases), TypeScript build and `npm run check:bundle`; verify synthetic workflows, confirm Development release, then release explicitly authorized web-only commit to main. Capture read-only pre/post counts and stable fingerprints of audited source tables, including health. Existing production data must be unchanged except any concurrent real user/Health Connect activity explicitly accounted for; do not suppress the existing companion. Physical Samsung testing and end-to-end authenticated device checks must be identified as pending unless performed.

## Interactive synthetic browser evidence

At 393×852 and 360×780, the signed-in loopback synthetic fixture was used to open Quick Capture from Today, Weekly, Reading/Log navigation and More. Saved a synthetic 30-minute reading session, opened its original editor, corrected it to 45 minutes and verified Weekly (0.5→1.25 hours) and Reading history (two records) without a copied activity. Saved a 60-minute Piano session yesterday, verified the historical date and Weekly (0.75→1.75 hours); saved a shortcut and verified its presence on reopen. Learning timer ran across closing the sheet and browser reload, recovered elapsed time, paused/resumed/finished, supported manual correction, saved and Undo removed the same entry. Captured a count-only rehab summary; opened the original Training editor and observed no invented exercise sets. Log showed each source once, including the backdated Piano entry. Food opened the original diary with the fixture's pre-existing consumed macros. The 360px form had a visible Save footer and no observed horizontal overflow. Non-physical browser evidence only; fixture did not provide a full account-specific Goal UI or actual camera/health hardware. Isolated fixture operations did not touch production.

Local browser-control round trips (single observations, including automation overhead, not phone timings): open Quick Capture 376ms; warm contextual open 147ms; choose Learning 25ms; save Reading until confirmed 120ms. No reliable V2.4 elapsed baseline is available; compare tap paths and quantitative build/query baselines instead. No production API timing claim.

Final 360×780 build: Weekly Mobility → Log → Save session increased the rehab target from 0 to 1, without altering Gym count. A second attempt showed the possible overlap with the original same-day rehab; Cancel left the count at 1. This was a disposable synthetic fixture; no actual rehab record or Health Connect upload was created.
