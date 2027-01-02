# Language and image models

One place for keys, models, limits and cost: `apps/api/src/platform/ai`. The settings page is `/settings/ai`.

## How to use it

- Text: `askModel(services, { companyId, branchId }, purpose, { instructions, text, files, schema })`, or queue it with `aiJobKind` and `queueAiJob` when somebody waits for the result.
- Anything else, such as pictures: `grantFor(ctx, 'fal')` gives provider, model and key or refuses; call outside any transaction; then `recordUse(ctx, grant, purpose, { inputTokens, outputTokens, images })`.
- Check the shape of every answer before using it, and show a person what was read before it is saved. The instructions are ours; whatever a file or a person wrote goes in `text` or `files` only.
- Never send a guest's personal data.

## What uses it

| Purpose | What is sent | What a person does before it counts |
| --- | --- | --- |
| `menu.read` (`catalog/application/menu-reading.ts`) | The photo or PDF of a menu | Ticks each dish on the import page. Allergens are left unsaid, so the dish cannot be published until somebody says them |
| `bill.read` (`purchasing/application/drafts.ts`) | A supplier's bill the server found no lines in | Checks the draft, as every bill draft |
| `menu.translate` (`catalog/application/translations.ts`) | Names and descriptions of the menu | Approves each draft. Texts with a link, markup or a number of their own are left out |

A file is sent only after `protectFile` has taken it: somebody else's private upload cannot be sent.

## Practice

`MF_AI_PRACTICE=1` makes the answers up on the server and sends nothing; each kind of work gives its own in `practice`. Used by the browser tests. Ignored in production.

## What the server is told

| Setting | What it is |
| --- | --- |
| `MF_AI_ANTHROPIC_KEY`, `MF_AI_GEMINI_KEY`, `MF_AI_OPENAI_KEY`, `MF_AI_FAL_KEY` | The seller's keys |
| `MF_AI_MODELS` | `{"provider":"model"}`: the usual model of each |
| `MF_AI_PRICES` | `{"model":{"input":1,"output":5,"image":0.04}}`: US dollars per million tokens, and per picture |
| `MF_AI_SELLER_LIMIT_FILS` | The most one company spends in a month on the seller's keys |

A model without a price is refused: its cost could not be counted.

## Open

- No call has reached a real provider. The request and answer shapes are taken from the official SDKs; the providers' documentation sites could not be opened.
- Two calls made at the same moment can both pass the limit.
- The bill reader still has its own key and a model written in code (`purchasing.reader_account`, `CLAUDE_MODEL`), from before this service. A company that has one keeps using it; moving it here would make this the only place.
- A menu reading takes up to 300 dishes and one translating 150 texts; press again for the rest.
