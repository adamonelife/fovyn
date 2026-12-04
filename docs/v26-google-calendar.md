# V2.6 read-only Google Calendar integration

## Status and prerequisites

Implemented the owner-scoped OAuth lifecycle and bounded read adapter. Google Calendar is **not configured** until the deployment has an approved OAuth web application and explicit server-side enablement. The current Google Sheets service-account configuration is not used: it does not grant customer-owned Calendar consent. No Google user or calendar has been connected during development. Native Android consent and actual access/refresh behavior remain acceptance gates, not verified results.

Use a customer-selected Google account. The OAuth project administrator must enable Google Calendar API, register an OAuth web client/consent screen, review Google's sensitive-scope and app verification requirements, and register the exact approved callback URL. See [Google OAuth web server guide](https://developers.google.com/identity/protocols/oauth2/web-server), [calendar scopes](https://developers.google.com/workspace/calendar/api/auth), [OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies). Do not enter secrets into chat or source control; configure the deployment's secure server environment directly.

| Server-only configuration | Requirement |
| --- | --- |
| `FOVYN_GOOGLE_ENABLED` | `true` only after the OAuth setup and migration have been reviewed |
| `FOVYN_GOOGLE_CLIENT_ID` / `FOVYN_GOOGLE_CLIENT_SECRET` | Credentials for the OAuth web application, not a service-account key |
| `FOVYN_GOOGLE_TOKEN_KEY` | Deployment-specific 32-byte random encryption key, base64-encoded; retain securely across deploys |
| `FOVYN_GOOGLE_REDIRECT_URI` | Alpha: `https://fovyn-plum.vercel.app/api/calendar-callback`; development: its approved persistent hostname with `/api/calendar-callback` |
| `FOVYN_ENVIRONMENT`, Supabase URL, publishable key | Existing trusted server environment settings |
| `SUPABASE_SECRET_KEY` or existing `SUPABASE_SERVICE_ROLE_KEY` | Server-only scoped repository credential; no `VITE_*` private key |

Google verifies the exact redirect URI. Arbitrary previews, request-supplied callback/redirect hosts and Test Mode fail closed. Keep Alpha and Development credentials and encryption keys separate. If Google consent is in Testing status, see Google's refresh token expiration/verification guidance; reconnect after revocation or expiration. No paid AI or additional hosted service was introduced.

## Data and scope

One account/environment connection stores selected calendar IDs and AES-256-GCM-encrypted refresh token only (plus a short-lived, one-use state hash and encrypted PKCE verifier during connection). Ciphertext is bound to owner, environment and purpose. Access tokens are server-memory only, and calendar events are read on request, not persisted. No private OAuth values are placed in browser code, browser storage, callback HTML, application logs or API responses. The server verifies the current Fovyn bearer with its established Supabase Auth endpoint before reading connection state. The callback does not accept owner IDs: it claims the expiring owner-bound pending state, then conditionally completes that generation only. Client roles have neither grants nor RLS policies on the credential table; normal calls query exact owner and environment and verify returned ownership. Do not add browser access to this table.

The sole requested Google scope is `calendar.readonly`; a response granting broader scopes is refused. Calendar selection supports up to eight visible calendars. The read window is bounded to 31 days, with bounded page reads, expanded recurring instances, cancelled/deleted removal, busy/free transparency, masked private event titles, all-day boundaries in each source zone and generic busy-only commitments. Partial/missing calendar data never proves availability. Fovyn does not send Google event create/update/delete requests. Refresh obtains a fresh server-side access token and uses guarded token rotation; invalid grants remove stale local token and mark reconnect needed. Disconnect blocks concurrent reconnect, attempts provider revocation then removes the connection; if revoke cannot be confirmed it tells the user to remove access from their Google Account. No separate activity or goal counter is created.

## User flow and acceptance

Open Planning → Google Calendar → Connect → Continue in Google. This explicit second tap preserves the existing Android trusted-origin/user-gesture HTTPS handoff to the system browser. Google disallows embedded WebView OAuth. After consent, the same fixed server callback displays a plain success/failure page; return to Fovyn and refresh to see selectable calendars. On browser, the callback offers a link back to Fovyn. Select calendars and Refresh, then check the calendar's daily commitments, all-day events, recurring commitments, overlapping busy times and transparent events. Disconnect and verify data is no longer shown, then reconnect if desired. No automatic event writes are available.

Automated tests use entirely synthetic credentials/provider responses: verify disabled configuration, owner isolation, Test Mode, exact callback, state expiration/replay, scope refusal, ciphertext binding/tamper rejection, selected calendar allowlist, refresh and invalid grant, partial reads, disconnect and revocation failure, timezone/DST and availability. No real user OAuth or Calendar data was exercised.

## Reminders

The schedule itself provides due/overdue and upcoming information in-app. Reliable background delivery is deferred: browser Notifications require explicit permission and mobile delivery normally needs a service worker/push coordination; existing native Fovyn has no reviewed planning alarm/notification mechanism. Android scheduling requires appropriate lifecycle, permission and battery/reboot handling. A future native implementation must be opt-in, user-controlled and cancel/reschedule accurately. Do not promise background alarms based on a continuously running timer. See [Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API) and [Android alarm scheduling](https://developer.android.com/develop/background-work/services/alarms).
