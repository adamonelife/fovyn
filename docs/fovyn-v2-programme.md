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
