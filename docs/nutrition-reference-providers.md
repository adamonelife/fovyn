# Nutrition reference providers

Fovyn uses live lookups on explicit search submission, with saved personal foods
available without any upstream request. Only selected records and diary snapshots
are stored. A bounded, per-instance ten-minute in-memory cache is not a catalogue
replica. No photo or account identifier goes to these providers.

| Provider | Scope | Licence and attribution | Limits/configuration |
| --- | --- | --- | --- |
| [USDA FoodData Central](https://fdc.nal.usda.gov/api-guide/) | Generic ingredients, foundation foods, US/global branded foods | CC0/public domain; attribution shown in results | Free server-only `USDA_FDC_API_KEY` (1,000 requests/hour/IP); DEMO_KEY 30/hour, 50/day for initial exploration only |
| [Open Food Facts](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/) | International packaged food and barcode coverage; community-contributed, uneven completeness | ODbL database, Database Contents License; source shown in results. No images imported. No bulk redistribution, no upload of personal custom records | Search 10 requests/minute/IP and products 15/minute/IP; explicit submit, bounded per-instance throttle/cache; provider requests app usage form and contact-email User-Agent |

Do not expose a provider secret or publish a user's custom food to an external
database. Store macro values at the explicitly identified basis only (100 g,
100 ml or stated serving). Unknown nutrition is represented by null during review
and requires confirmation before logging; optional unavailable fibre is noted
and recorded as 0 only for compatibility with the historical numeric diary.
Existing foods remain one-serving records unless explicitly populated with a
different basis. Diary macro values and food/recipe snapshots are independent
of future provider changes. No density conversions or inferred portion weights.

Coverage in Indonesia depends on the product's availability in Open Food Facts;
label-based custom creation and barcode reuse are the fallback. USDA key is
recommended for normal generic-food usage. No paid service is required.

### Indonesia-first search

Search ranks Open Food Facts entries explicitly tagged as available in Indonesia
ahead of foreign branded matches. Generic USDA entries are retained, and a small
set of exact Indonesian generic ingredient names is translated for USDA search
only. Results retain the original provider identity, food label and nutritional
basis; a translation does not assert that a local recipe and generic food have
the same nutritional values. Mixed dishes are not substituted with ingredients.

### FatSecret eligibility gate

FatSecret's [API editions](https://platform.fatsecret.com/api-editions) and
[storage guidance](https://platform.fatsecret.com/docs/guides/storable-data)
must be confirmed before live activation. Indonesian localisation requires an
eligible non-US entitlement; the standard free US catalogue does not provide it.
Default retention rules do not permit the permanent macro snapshots Fovyn needs.
Obtain written permission for historical food/serving nutrition and diary
snapshots, confirm the exact localisation and barcode scopes, fee/quotas,
attribution requirements and static outbound IP requirements before implementation.
Do not add a FatSecret secret to browser code or enable provider calls without
explicit licensing and cost approval. Existing providers remain operational in
the meantime.
