# Fovyn V2.4 — Phase A audit and approval proposal

**Date:** 4 December 2026 (Asia/Makassar) · **Status:** branding revision complete; awaiting revised visual-direction approval.  
**Baseline:** V2.3 production `ce21f0de9282ac710de8d15bfd5d1e377f8d308c`; Development register `ab2c929`.  
**Visual proposal:** [brand identity sheet, six principal mobile screens, sign-in, native startup and desktop navigation examples](v24-screen-proposals.html). Data is illustrative only; the prototype never communicates with Fovyn or any provider.

## 1. Evidence and audit

Five parallel specialists inspected navigation, frontend performance, backend reads, Android UX and accessibility. The lead inspected existing source and the live production sign-in screen. The signed-in browser session was unavailable; prior Samsung screenshots and device feedback establish visible issues, but this is not a new physical-device acceptance test. No production data was queried or changed for this audit, no app screens were modified, and no new APK was built.

| Surface | Current evidence | Proposed change |
| --- | --- | --- |
| Shell / navigation | `main.tsx` renders a core-module strip, desktop rail, six mobile tabs, More overlay and floating add. Training opens a modal over Log; nutrition and several modules live in `TrackHub`. Parent/local active state can disagree. Screenshot shows bottom navigation and FAB overlapping content. | One route registry, five configurable mobile positions and compact desktop sidebar; remove redundant shell strip and FAB; genuine module landing screens; accessible current-route state. |
| Today | `HomeModule` begins with greeting/planning/clearing/expected cards and duplicate Open Log actions. Useful daily activity and week priorities have low placement. `loadHome` reads secondary data before rendering. | Compact date/greeting/account; concise daily metrics with missing-data labels; weekly preview and one Log action; defer secondary planning, review, expected items. Preserve Clearing review functionality. |
| Weekly | `WeeklyModule` leads with introduction, goal controls/date/summary, health grid and detailed entries before targets. Separate health controls keep refreshing while visible. | Date range and milestone summary, seven compact target rows with existing contextual presets, collapsible activity detail, Health and Nutrition summaries. Preserve actual/estimated steps and explicit energy source labels. |
| General Log / History | `AllLogModule`, `LogShell`, TrackHub and global + repeat entry routes; category strip remains on individual module screens; separate History view has useful analytics. Initial result cap is after fetching history. | Log becomes source-labelled timeline with paging, one existing capture action and source/date/filter controls; History/analytics remains accessible as a subordinate view; edits still route to originals. |
| Training | `WorkoutModule` has several full-width action buttons and gym/template administration before templates. Startup loads full session/set history. | Dedicated landing focused on Start Manual Workout, selected gym, templates, recent history, PB and library. Administrative actions secondary. Keep actual workout logger, exercise selection, set entry, recovery programme and progression calculations intact. |
| Personal Bests and library | `PersonalBests` already has keyboard chart points and calculator dialog focus management; catalogue variations and gym-specific equipment work. Full historical fetch grows with each workout. | Preserve calculator, all-time records, chart details, catalogue aliases/variants; split the route and load independently. Keep same calculation inputs and exercise identities. |
| Nutrition | Nested Log chrome, many repeated entry routes. Repository fetches latest 300 and filters client-side, potentially giving false empty past dates. Native barcode adds extra Open Camera tap. | Daily diary first, search and barcode prominent, manual entry/recent/weekly plan secondary; day-scoped accurate consumed records, preserve planned/Eaten/Skip/Undo, serving editor and existing provider priorities; one scanner invocation per explicit tap. |
| Reading | Entire book catalogue paged before module completes; search/actions and status filters occupy space. | Current reading and time first, one Log Reading and one Add Book, collapsible filter area, separately loaded/paged library and history. Preserve aliases, duplicate prevention, series/order, ownership, statuses and one-tap completion. |
| Goals | Clickable non-keyboard card and unnamed chevron; list loads rule and historical links before current progress. | Compact progress rows, clear automatic source/traceability, keyboard activation, open source, current period first, details on demand; manual confirmations only when applicable. |
| Recovery / sleep | Existing tabs and imported sleep panel; native/web chrome may conflict. | Source-labelled sleep/recovery summaries, clear unavailable states, compact records; no medical or exposure calculations introduced. |
| Finance / general activities | Nested Log navigation and inconsistent heading/cards. | Dedicated accessible module route, currency-aware rows and existing entry flows, shared chrome, no financial calculation changes. |
| Account / authentication | Existing production sign-in has branded light form; previous startup failures and lease diagnostics require preserving session recovery. Health account text hardcodes disabled uploads even if trial enabled on device. | Keep branding and secure native auth behavior; concise loading/retry/sign-in UI. State on-device writer status accurately or say device status must be checked; never infer enabled/disabled from a read-only check. |
| Android / sheets | `UnifiedActivity.kt` handles system bar, IME and cutout padding; CSS independently adds safe-area/fixed offsets (73px bottom box, 88px floating control, 105px main padding); 82/92/94vh sheets. Native Back knows browser history, not React state; backgrounds task at root. | Single inset owner, dynamic viewport, scrollable body and sticky actions, no overlay obstruction; close topmost sheet or directory first, then route history; root task behavior remains native. Protect active workout drafts. |
| Accessibility | Shared Modal has fixed title ID, no universal focus trap, Escape or restore focus. Some symbols/icon-only buttons unlabelled, goals card not keyboard-operable, bottom active state visual only. Several targets 32–40px and muted foreground below 4.5:1. | Shared dialog/sheet behavior, unique IDs, semantic controls, visible focus, Escape/Back, inert background and focus restoration. 44px minimum / 48px preferred, accurate progress meter semantics, label input fields and use live status. Preserve PB calculator and Recovery tab patterns. |

## 2. Approval design system

Retain Fovyn's **approved organic growing-F, current Georgia wordmark treatment, Manrope interface and tagline Grow More Good Days.** The first mockup was too generic. Revised direction is anchored to the locked Fovyn identity in `docs/forest-v1-reference/README.md`, the tagline amendment, the Forest master specification and current application source. No re-created mark, invented wordmark, rebrand or decorative gradients in the functional app. The only gradient is the one in the approved mark itself. Warm stone is retained for authentication, mark contrast and selective neutral accents; deep forest links the active navigation and selected states to the mark; charcoal remains the functional canvas. Forest/archive and Canopy remain preserved but inactive.

| Token | Proposal |
| --- | --- |
| Canvas | `#17191B` (existing manifest colour) |
| Surface / card | `#202625` (supporting proposed token) |
| Raised surface | `#293630` (supporting proposed token) |
| Separator | `#3B4741` (decorative only; interactive borders must pass contrast checks) |
| Primary text / warm stone | `#F4F2ED` (existing `--stone`) |
| Secondary text | `#A8B6B0` |
| Forest and deep forest | `#173F34`, `#0D3028` (existing `--green`, `--deep`) |
| Moss | `#486A44` (existing Android theme accent, secondary support) |
| Primary accent | `#B6D64B` (existing `--lime`); on-accent text `#173F34` |
| Error | `#F1A7A2`, with understandable text not colour alone |
| Typography | Existing Georgia serif wordmark for brand lockups only, Manrope/system fallback for interface; 24–26px mobile page title, 16–18px section, 14–16px body, 12–13px secondary labels, tabular metrics 24–30px. 11px nav labels only alongside clear icons. |
| Spacing | 4/8/12/16/24px; page gutter 16px, row gaps 8px, section spacing 16px. |
| Corners | 10px control, 12–14px card, 16px sheet; simple solid surfaces/borders, no gratuitous shadows. |
| Control sizes | 44px minimum actionable size, prefer 48px; rows around 56–64px with accommodating height for large text. |
| Navigation | 5 cells, around 64px plus the platform inset only when necessary; desktop compact sidebar instead. |
| Modal/sheet | One shared primitive: title, close, scrollable body, sticky accessible action area; desktop dialog or side sheet as appropriate. No fixed vh-only trap. |
| Charts / progress | Compact axes and tabular numeric labels, non-colour-only statuses; exact values, honest unavailable states, accessible chart points. Goal overachievement retained, ARIA value bounded or descriptive. |
| Loading / errors | Reserve final geometry, show concise status, retry on failure, keep manual fallback; don't show placeholder zeros for unknown health data. |

Calculated sample contrast ratios for the revised palette are documented in the [brand audit](v24-brand-audit.md). Real rendered controls, links, charts, disabled states and focus rings still need testing.

Build on `src/ui.tsx`, `ui.css` and `shared-ui.css` rather than a parallel UI kit. Standardize legacy sheets progressively, preserving their submit/undo and authoritative record contracts. Increase text and target sizes rather than shrinking them to gain density. Reduce empty card padding and duplicated chrome.

## 3. Navigation and workflows

Mobile default: **Today | Training | Nutrition | Reading | More**. Exactly three unique centre positions, configurable from More; Today/More fixed. Eligible: Training, Nutrition, Reading, Weekly, Recovery, Finance, Goals and existing Planning. Use an allow-listed versioned account-scoped preference (initially device-local, no schema change required); defaults for new users. More lists available modules even when pinned, in meaningful groups: Wellbeing (Weekly, Training, Nutrition, Recovery), Life (Reading, Goals, Finance, Activities, existing Planning), Records and account (Log, History detail, Settings). No Forest/Canopy placeholders. Desktop uses the same route registry and a compact sidebar, not mobile bottom tabs.

Route state must preserve canonical source IDs, activity dates, selected gym, module filters and active workout drafts. Back closes the topmost sheet, then More/module subview, then previous route; respect auth history and prevent accidental loss of unsaved workouts. Navigation must have `aria-current=page` and avoid re-fetching identical data after an immediate return where freshness remains valid.

One reusable **Log activity** entry point delegates to the existing Log capture flow from Today or the Log screen. No persistent floating + or competing shell nav. Contextual controls are not duplicates: Start Workout, Add Food, Scan Barcode, Log Reading, Finished, Eaten and Weekly quick presets remain where users need them and call existing canonical writes. Full universal capture is V2.5, not this milestone.

| Task | Current source-based flow | Proposed acceptance |
| --- | --- | --- |
| Start manual/template workout | Training tab → chooser → selection | Training tab → direct Start/template; 2 taps, no worse than today. |
| Weekly from Today | Existing fixed Weekly tab | One tap via explicit Today preview link or a pinned Weekly tab; 2 taps via More otherwise. |
| Search food | Nutrition tab → food search with inherited Log chrome | Nutrition tab → Search Food. |
| Scan barcode on unified Android | Open nutrition → scanner → separate native camera button | One explicit Scan Barcode invocation from Nutrition; manual input fallback. |
| Log reading | Reading/Weekly plus entry action | Reading/Weekly contextual entry with existing presets; no duplicate counters. |
| Find other module | More root list or separate core strip / Log tabs | More → actual module (2 taps) or configurable pinned shortcut (1 tap). |

These are source-derived tap paths, not measured physical-device interaction counts.

## 4. Performance evidence before implementation

Measured locally using V2.3 build and actual repository functions against synthetic mocked transport; no personal data, no paid calls. Byte totals are decimal kB and `gzipSync` on all HTML-initial JS/preloads. Vite's own reported V2.3 main-only gzip figure is ~295.29 kB, a different compression calculation. Don't compare the two as if identical.

| Measurement | V2.3 baseline | Proposed gate/experiment |
| --- | ---: | ---: |
| Initial JS raw, including preloads | 1,075,272 B | Disposable split build 538,964 B |
| Initial JS gzip, including preloads | 293,235 B | Disposable split build 164,971 B (−43.7%); release budget ≤200,000 B |
| Initial CSS gzip | 42,714 B | Disposable split build 37,581 B; release budget ≤40,000 B |
| Today repository calls, empty fixture | 18 (auth + RPC included) | Measure first useful summary separately |
| Today configured fixture (1 auto goal, 1 habit, 1 tracker) | 34 (auth + RPC included) | ≤12 initial core data calls / ≤3 dependency stages |
| Weekly initial fixture incl profile + health | 14 | ≤12 initial if compatible; no unchanged duplicate historic-week reads |
| Reading load (900 books fixture) | 8 | Current reading + summary independently, library paged on demand |
| Nutrition empty fixture | 7 | Selected-day diary independent of full catalogue/history |
| Manual workout one historical session | 8 | Bound startup by required latest performance; preserve full PB history separately |
| PB one historical session | 8 | Lazy route, complete paginated records, never silently truncate PB totals |

Additional pure CPU median measurements: Weekly 7 categories, 300 logs and 20 workouts 0.057 ms; PB 10,000 sets/500 sessions/120 variations 11.105 ms; reference ranking 1,000 exercises 2.120 ms; local filtering 900 books 0.032 ms. No end-to-end device timing yet. The disposable code-splitting experiment compiled but is not shipped or browser-verified; it creates 23 initial JS requests versus one, so Phase B should consolidate known shared chunks and measure cold/warm module latency instead of relying on bundle size alone.

Performance work packages:

1. Split active module routes and archived forest code/styles; small shell with error/retry boundaries; opportunistic preload pinned destinations only after first usable view. Preserve old/new native auth and service-worker behavior.
2. Today prioritise daily/weekly summaries, then secondary planning/review; gate inactive Forest-specific queries but preserve visible Clearing review; share profile/owner/options within one request. Goals current windows first, individual history only on demand.
3. Log source/date paging and bounded links rather than client-side cap; keep deterministic stable source identity, explicit overlap review and totals. Avoid duplicate tracking/canonical reads and unbounded history.
4. Weekly bounded reads, historical view refresh only when appropriate; don't alter writer or health energy logic. Coalesce mutation invalidations scoped to current account, context/date/source; immediately reflect successful edits, no stale TTL cache of progress.
5. Training latest needed history on startup if exactly equivalent; PB full paginated calculations separately; compare previous-weight suggestions, all-time rep records and active workouts. Nutrition selected local date first; Reading current reading/this-week independently from paginated library. Retain authoritative duplicate checks, no silent truncation.
6. Keep existing search submission/cancellation, correct stale query results, show local exercise matches immediately, debounce only where appropriate. No speculative indexes/migrations: synthetic EXPLAIN first, additive owner-scoped changes only if proven necessary.

Measure with unchanged synthetic 100/1,000/10,000 record fixtures and compare p50/p95 query count, cold/warm load, first usable content, module navigation, search and rendering; record unavoidable network effects, correctness and scope. Test actual Samsung when user can verify, and distinguish browser viewport/emulator evidence.

## 5. Android and safety boundary

Unified Android is a trusted remote WebView. Most shell changes can be released without APK; native hardcoded light system/theme colours and native Compose Health Connect design legitimately may need a small signed UI-only update. Phase B must identify necessity and test before proposing distribution. Existing app ID/signing/update compatibility and secure origin/bridge/auth fail-closed behavior remain invariant; marker currently matches `FovynUnified/2.2`, so any native version change must explicitly test old/new markers and missing bridge. Preserve existing companion and writer state, do not activate an additional writer, do not touch Health Connect ingestion, manual corrections, calorie accounting or cycling formula.

Health UI design: compact status row; permission and available record categories in rows; one Check Data primary action; last successful server sync distinct from local read-only check; actual upload state or honest unknown; settings/permissions secondary; no duplicate toolbar. Preserve permission/error diagnostics. Native scanner must use exact trusted origin and explicit tap, handle cancellation, denied permissions, unknown product and offline failure without creating fake records.

## 6. Implementation and verification after approval

One coordinated implementation on Development; specialist ownership boundaries: shared tokens/components + shell (lead), module navigation/Today/Weekly, module presentation, frontend splitting, backend scoped reads, Android visual-only compatibility and QA. All changes reviewed before integration and production. No database backfill or private data copy. If any high-risk data operation arises, stop and obtain separate approval. No paid AI, no new infrastructure costs, no future V2.5 feature work.

Acceptance gates: full regression suite incl V2.3 data propagation and RLS; data fingerprints/counts for affected authoritative tables; 360×780, 393×852, 412×915 plus landscape/desktop, 200% text, focus, labels/roles, keyboard/save visibility, no overflow, reduced motion; native Back, cold/warm login/restore, camera return, permission/error/empty states, real device only where actually verified. Check all modules and exact workout/PB, nutrition, reading, cycling, goal calculations. Existing live sign-in is visible, but no authenticated fixture exists locally; user device acceptance remains separate. V2.4 release must report measured before/after and any blockers instead of declaring untested behaviour correct.

**Approval checkpoint:** approve the revised established Fovyn identity, warm-stone authentication, charcoal/forest/lime functional palette, compact hierarchy, five-position configurable navigation, and consolidated Log action shown in the prototype. Broad visual implementation and rollout remain stopped until that approval.
