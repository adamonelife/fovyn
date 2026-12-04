# V2.6.1 — Historical workout entry

Explicit targeted exception authorised by Adam on 4 December 2026. The existing Training editor accepted a past date (no lower limit), gym, exercise variations, actual sets, duration and direct save. Exact time and pre-save duplicate detection were absent; live suggestions are inappropriate as historical facts. Existing normal workout flow is retained.

## Android

1. Open Training (More → Training if not pinned), select the gym where the workout occurred.
2. Tap **Log past workout** and select an exercise/variation. Search or select existing personal exercise. Add any other exercises using **Add exercise**.
3. Set Date and actual Workout time if known (leave blank if unknown), Workout type and Variant (e.g. Push / A). Record actual weight and reps for every completed set. Add/remove set rows as needed; leave unknown load blank instead of guessing. Bodyweight, duration and notes are optional facts, not estimates.
4. Tap **Save completed workout**. If the same date contains a saved workout or likely Health Connect strength import, review the warning and go back if duplicated; select Save separately only if the entry is genuinely distinct or records the detailed sets of an imported session. No source is merged or deleted. Internet required for review and save; no silent offline replay.
5. Open Recent workouts or **View full history** to check the saved entry. Use **Correct date / time** to correct date/time only without recreating child records, or the existing **Correct session** to adjust other details/sets. PBs and Weekly/Log/linked Goals derive from the actual record; previously configured goal bindings only. Date is authoritative; a known local time is stored in existing `source_payload` JSON alongside timezone and rederived after corrections. Unknown time remains unknown. Existing Health Connect records, calorie/step/cycling calculations, native writer and overrides unchanged. Prior same-day legacy records with unknown actual time retain legacy ordering fallback.

## Verification

- Synthetic browser at 393 × 852, 9 November 2026 06:30 (25 days prior), example gym, Push A, fixture incline dumbbell press, 24 × 10 / 26 × 8 / 26 × 6, 50 minutes. Saved confirmation and PB, previous 4 December session preserved, Training shows 9 November. Verified date/time and exact sets on detail in isolated run; no test records in personal account. Duplicate review on an existing selected day prevented immediate write; cancelled, selected historical date and saved distinct session. No horizontal overflow.
- Synthetic repository tests: owner and context scoped duplicate reads, original Health Connect unchanged, actual date/time and gym/variation/set persistence, unknown load null, canonical past week/Log/bound Goal progress, date correction across weeks and time correction without child replacement; invalid dates, future times and unrecorded sets rejected. PB chronological derivation includes time when supplied. Full regression 661 passing, 14 environment-dependent skips. TypeScript, production build and bundle budgets passed. Actual Samsung acceptance remains separate.
- No migration, APK or new service; existing `training_sessions.source_payload` is JSONB and performed_on DATE, verified hosted schema. No personal workout import performed automatically. V2.7 remains frozen.

## Release evidence

Exact commit `8834363e6221ce48f596f33963a97de71fac3957`. Development `dpl_FvaDTCxV9vCQMcg9DntWi14jBS6M` READY / HTTP 200; production `dpl_4U8Ty5n4ZesaeztcYKrFChBmUqN8` READY, `https://fovyn-plum.vercel.app/` HTTP 200 and correct title. No error/fatal groups in initial scoped runtime check; not authenticated physical acceptance. Read-only pre/post counts and fingerprints match on all 25 audited tables; no actual production test writes. Initial compressed JS 178,076 B, CSS 39,559 B, within existing budgets. Rollback target is the V2.6 web baseline `dpl_7F8WdskqonoGLcbYvPWz7tUtNDSE` if urgently needed; saved actual records remain authoritative. Weekend freeze resumes at this release.
