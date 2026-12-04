# Fovyn V2.4 — Release verification

4 December 2026, Asia/Makassar. Scope: approved UI/UX, navigation and performance overhaul, not new activity features.

- Original growing-F, no background tile or altered artwork; 54px image box giving about 47px visible symbol on Today. Full brand lockup on sign-in and onboarding. Charcoal/forest/lime with warm-stone authentication. [Proposal](v24-screen-proposals.html) and [brand audit](v24-brand-audit.md).
- Fixed Today and More with three configurable, unique, device-local account-scoped shortcuts (default Training, Nutrition, Reading); desktop rail; module directory and consolidated Log entry. Domain actions still write canonical records. Existing History/Log deep links retained. No global floating action covering content.
- Today compact day and week summaries, independently loaded secondary detail; Weekly compact targets, explicit unknown health coverage, contextual logging and expandable details; Nutrition diary and food/barcode entry first, Reading current books and logging first, Training start/templates/recent/PBs first. The active logger retains its proven warm-stone presentation and logic. Supporting modules share the same dark surfaces and accessible sheet behavior.
- 49 shared dialog usages including keyboard/focus trapping, Escape/Back, nested isolation and focus restoration. Reduced motion supported; 44px controls on refreshed surfaces. Real device keyboard/screen reader acceptance not performed.
- No new schema, production data writes, calorie logic, cycling formula, native ingestion, signing or APK changes. Neither writer status nor the existing companion changes. Current native shell/system bars may retain the existing light theme; native camera and Health Connect runtime require Samsung verification. No paid AI. Forest and Canopy remain archived.

## Measured engineering verification

| Metric | Before | After |
| --- | ---: | ---: |
| Initial compressed JS including modulepreloads | 293,235 bytes | 176,007 bytes (−40.0%) |
| Initial compressed CSS | 42,714 bytes | 39,530 bytes (−7.5%) |
| Empty Home same-fixture read count | 20 | 15; first Today summary 10 |
| Reading opening: 895-book fixture | 895 | 2 relevant books; full library on demand |
| Training recent-session candidate (1,200 fixture) | 1,200 | 1 |

Method: production Vite build; deterministic gzip of unique HTML entry/modulepreload assets; scoped query fixtures. Budgets 200,000 JS/40,000 CSS pass. No physical-phone latency claim. Weekly pages over 1,200 imported records, and nutrition history beyond the old 300-entry limit; historical-week polling reduced. Search and active logs retain explicit cancellation and scoped data reads.

Automated regression: 555 passing, 14 skipped (authenticated integration environment not configured), 89 test files passed; TypeScript, build and bundle budgets pass. The isolated browser uses only synthetic data; no production account sign-in or actual external food/barcode calls. At mobile 393×852 and 360×780, checked five-position navigation, configurable shortcuts, Today, Weekly quick reading entry and Reading history update, sheet Back/focus, Nutrition and manual barcode fallback, and Training active logger. Desktop navigation also inspected. Genuine Samsung camera, Health Connect and device timing require acceptance. Production database preservation is checked with read-only aggregate fingerprint comparison.

## Release evidence

Development deployment `dpl_8iBzjxyFCHdQmg3KGdxRXzrnCeJG` READY, HTTP 200. Production commit `28f82e7a90f9d1dc6488ae346027765d050c4919`, deployment `dpl_CTWGoX2GRNUy1ZQ2b4PiA9DFDCXr` READY, verified production alias `fovyn-plum.vercel.app` HTTP 200 and new JS entry served. No error/fatal runtime log groups returned for the new deployment in the initial 15-minute window (not a guarantee of client-side runtime acceptance). All 18 audited production tables returned identical counts and row fingerprints across the release window, including 895 books, 12 training sessions, 275 sets, nutrition, goals, weekly records and the health tables. No production test mutations were performed. Native and signed-in production workflow acceptance remain outstanding.
