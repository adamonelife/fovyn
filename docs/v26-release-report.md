# V2.6 release verification — 4 December 2026

## Scope

Planning is part of the existing My Plan domain; existing task/goal and programme records remain intact. Two additive schedule tables store intention and sparse exceptions, not completed activity. The read-only calendar OAuth table is environment/owner scoped and server-only. No health ingestion, cycling/calorie logic, existing data migration, APK, AI, or new paid service.

## Acceptance evidence

- Disposable local mobile browser, 393×852: create 45-minute Reading plan from its weekly target; actual remains 0.5h, scheduled 0.75h; complete via Quick Capture; actual becomes 1.25h, scheduled zero, one completed plan and original source, Weekly also 1.25h. No horizontal overflow.
- 360×780: plan recurring 45-minute Piano sessions, inspect day/week, skip Saturday only; Friday and Sunday remain scheduled, actual 0.75h unchanged, scheduled falls from 2.25h to 1.5h. No horizontal overflow. These are synthetic, not personal or physical-device results.
- Google OAuth and event reads tested with synthetic provider responses; deployment credentials and live user consent are not configured. No calendar event modifications. Availability unknown without verified selected calendar coverage; suggestions based on selected busy commitments and timed plans within stated 07:00–22:00 window. Native reminders deferred; in-app upcoming/overdue available.
- Two additive migrations applied successfully through Supabase. Read-only schema verification: all three new tables have RLS; schedule tables have three policies each (owner, context, scoped test cleanup). Anonymous roles cannot select any, authenticated users cannot select OAuth credentials, server-only calendar access. All new tables initially empty. No synthetic records written in production.

## Release gate

Full regression, bundle and deployed release verification recorded below after final build. See [QA/checklist](v26-qa.md) and [secure calendar setup](v26-google-calendar.md). Physical Samsung acceptance and live Google authorization remain outstanding.
