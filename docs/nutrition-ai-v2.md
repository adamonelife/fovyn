# Nutrition AI V2 — configuration (disabled by default)

Existing screenshot import and new photo recognition use a shared authenticated server adapter. No AI calls occur until deployment configuration meets **all** requirements:

- `OPENAI_API_KEY`: server-side project key.
- `FOVYN_NUTRITION_AI_ENABLED=true`: explicit paid-service activation; do not set without approval.
- `FOVYN_NUTRITION_AI_ALLOWED_USER_IDS`: comma-separated account UUID allowlist; required even if key is present.
- Optional `FOVYN_NUTRITION_AI_MODEL`: default `gpt-5.4-mini` (supported image input and strict structured outputs).
- Existing Supabase URL and publishable key variables for bearer-session validation.

OpenAI model documentation: https://developers.openai.com/api/docs/models/gpt-5.4-mini
Vision usage: https://developers.openai.com/api/docs/guides/images-vision

Illustrative, not a quotation or hard cap: $0.75 per million input tokens, $4.50 per million output tokens on 3 December 2026. A formatted meal photograph or several screenshots may consume roughly thousands of image/text tokens plus hundreds to a few thousand output tokens. At 2,500 input + 1,000 output, approximately $0.0064 per call; at 15,000 input + 3,000 output, approximately $0.025 per batch. 30 photos plus 4 batches around $0.30 monthly at those illustrative usage levels. Actual bill depends on photo sizes, model token accounting and output length. Set an OpenAI project budget/alerts before granting approval.

Client limits: 25 MB original image, JPEG compressed to a maximum 1600-pixel edge, 3.5 MB encoded batch, 10 screenshots or one photo per request. The server stores no image or upstream record (store:false), sets no-store response headers and does not log images, credentials or provider payloads. Provider retention policy still applies. No durable image cache; current review remains local and does not repeat paid inference while editing.

Photo macros and ingredient portions remain estimates; database matches are only automatic on a unique exact unbranded name with complete known gram-basis nutrition, or can be selected explicitly. Unknown amounts block save. The diary snapshots the reviewed macros and notes; a saved meal is labelled estimated and stores its ingredient-level recipe components and provenance. The diary also retains the complete reviewed photo snapshot. Meal plans retain manual input and original planned/eaten/skip/undo semantics, with explicit review before save.

No live provider calls were made during development. Production meal-photo recognition and screenshot extraction need user approval and a real screenshot/photo test after activation.
