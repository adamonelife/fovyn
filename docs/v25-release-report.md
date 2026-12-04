# Fovyn V2.5 — Universal Quick Capture verification

4 December 2026, Asia/Makassar. Permanent principles: **Enter once. Use everywhere.** User-scoped source identity, no second activity database, no data rewrite, no new costs or paid AI.

| Capture | Authoritative destination |
| --- | --- |
| Reading / audiobook time, optional current book | Existing `weekly_activity_entries` Reading sessions |
| Piano, learning, personal projects, social, hobbies/leisure and existing custom Weekly categories | Existing explicitly configured or unique compatible canonical source, otherwise existing general activity category (not a cloned goal counter) |
| Mobility / rehab | Actual count-only tagged `training_sessions` rehab completion, no invented exercises, sets, duration or health records |
| Walking, cycling, general exercise | `cardio_entries`, with optional measured distance and possible Health Connect/Training overlap review |
| Existing configured hobbies, metrics, social, and other log items | Original `hobby_entries`, `tracking_records` or configured source; specialized/day-cardinality workflows remain in their modules |
| Workout / food | Existing Training logger / Nutrition diary, no record created merely by opening |

Quick Capture appears through Today, Weekly, General Log, Reading, More and desktop navigation. It uses the V2.4 shared sheet pattern, preserves the five positions, provides amount/date review and completion confirmation, and links saved identities to original source record editors. Manual goal confirmations remain unchanged; explicit source bindings calculate derived progress. No new targets are imposed. Previous-week capture uses the chosen week, dates use account timezone, and date/time modes include Now, Earlier today, Yesterday, Custom and optional start/end. Reading and other duration timers use real timestamps, scoped local persistent metadata and stable IDs; no automatic record on finish, review/correct and Save. Recent/frequent options use bounded actual 60-day history (48 rows/source); shortcuts are local to account/context. Retry state is locally recoverable without routing to a changed source or overwriting a previously saved identity. Soft-delete Undo is available for supported records; zero-set mobility summary can be corrected via its original record but is not soft-deletable under existing training schema. Health overlap is a review, never automatic merging or deletion. Measured steps, cycling equivalent conversion (6 km = 5,000) and calorie accounting unchanged.

Voice: deferred after reviewing official [Android SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer) and [browser compatibility and recognition handling](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition). On-device Android API requires capability checks and microphone permission/bridge (currently app permits camera only); browser support is variable and recognizers may use remote services. No microphone or AI integration added.

## Verification

Full regression 600 passing, 14 skipped (unconfigured authenticated integration environment), 94 files passed; TypeScript production build, lint-style diff check and existing bundle budgets passed. See [QA details](v25-qa.md) for synthetic cross-module repository and browser evidence. No production data test writes. Physical Samsung native runtime/camera/IME and actual device latency remain unverified. No new APK required for web changes; companion remains operational and unchanged.

| Initial compressed assets (including modulepreloads) | V2.4 | V2.5 |
| --- | ---: | ---: |
| JavaScript | 176,007 B | 176,559 B |
| CSS | 39,530 B | 39,559 B |

Lazy Quick Capture route incremental build chunk ~15.6 KB gzip JS and ~2.14 KB CSS; none loaded on initial entry solely for capture. Open performs one timezone read, metadata three table reads, recents five to nine, all on demand; associated book list only for Reading and full library only by request. Reading with book save three table operations (one insert), retry one read/no write (excludes auth/read-side refresh). Read-only production preflight confirmed source columns, constraints and canonical tracking identity trigger. Production counts and fingerprints checked around release. Development preview and live alias verification recorded after release.

## Release evidence

Verified read-only production source policies retain owner and test-context constraints for the relevant authoritative tables. Development deployment `dpl_EkUdmCK7MQnuVVFYe1kLFRfynZR5` READY, HTTP 200. Exact tested commit `67c2eb32469cf33bb2f3327435bbad64536eed64` published to main; production deployment `dpl_9hp3DGE2fPsQps6ZdPkyAU2PESdk` READY, alias `https://fovyn-plum.vercel.app/` HTTP 200 serving new JS asset. No error/fatal groups returned for this deployment in initial 15-minute window (not a guarantee of client runtime). All 21 audited production tables identical counts and row fingerprints before and after: includes 895 books, 12 training sessions, 275 sets, 6 templates, 18 general/reading activity records, 19 nutrition entries, health imports and overrides, goal rules/contributions, hobby/metric sources and finance. No test writes in production; no schema or native change.
