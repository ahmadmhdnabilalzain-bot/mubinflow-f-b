# Language models: one shared service, menu reading, bills, translation

## Built

| What | Where | Proof |
| --- | --- | --- |
| Keys (the seller's or the venue's own, sealed), provider (Gemini, Anthropic, OpenAI), models in settings, monthly limit, cost shown | `platform/ai`, `/settings/ai` | `platform/ai/ai.test.ts` |
| 7.4.13: a menu from a photo or PDF, added dish by dish once a person has ticked it; allergens are never taken from it | Menu, Dishes and drinks, Import | `catalog/menu-reading.test.ts`, `e2e/ai.spec.ts` |
| Supplier bills the server finds no lines in go to the company's model | `purchasing` | `purchasing/reading-model.test.ts` |
| 7.4.14: menu languages drafted by the model, each approved by a person | Menu, Menu languages | `catalog/translations-model.test.ts`, `e2e/ai.spec.ts` |
| For the picture work: price before spending, a batch held against the limit, only delivered pictures counted, the seller's own use | `platform/ai/account.ts` | `platform/ai/ai.test.ts` |

How to use the service and what the server is told: `docs/modules/ai.md`.

## Not proven

- **No call has reached a real provider.** The request and answer shapes come from the providers' official SDKs; their documentation sites are blocked in this session (`ai.google.dev` and `developers.openai.com` would have to be allowed in the network settings). The tests use stand-ins that answer like them, also with broken and dishonest answers.
- How well real menus, bills and dish names are read or translated is therefore unknown.
- The Arabic texts were not checked by a native speaker.

## Open

- The bill reader still has its own key and a model written in code, from before this service.
- Two text calls made at the same moment can both pass the limit; picture batches cannot.
- The service is in every plan: the monthly limit holds the cost. The owner may want it in particular plans.

## Checks

| Run | Code | Result |
| --- | --- | --- |
| `pnpm test` | `4d259ffc` | 413 files, 3267 tests passed |
| `pnpm build` | `4d259ffc`, `aa0b6f43` | passed |
| `pnpm e2e` (all) | `4d259ffc` | 321 passed, 2 failed: `payment-companies.spec.ts`, not part of this work |
| `pnpm typecheck`, lint | `aa0b6f43` (stage-5 with this work) | passed |
| AI, catalog, purchasing, plan list and security tests | `aa0b6f43` | 51 files, 340 tests passed |
| AI, every-page and payment-companies journeys | `aa0b6f43` | AI and every-page passed; the 2 payment-companies journeys still fail |
| `deploy/test.sh` | `aa0b6f43` | not finished when this was written |
