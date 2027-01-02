# Language and image models

One place for keys, models, limits and cost: `apps/api/src/platform/ai`. The settings page is `/settings/ai`.

## How to use it

- Text: `askModel(services, { companyId, branchId }, purpose, { instructions, text, files, schema })`, or queue it with `aiJobKind` and `queueAiJob` when somebody waits for the result.
- Anything else, such as pictures: `grantFor(ctx, 'fal')` gives provider, model and key or refuses; call outside any transaction; then `recordUse(ctx, grant, purpose, { inputTokens, outputTokens, images })`.
- Check the shape of every answer before using it, and show a person what was read before it is saved. The instructions are ours; whatever a file or a person wrote goes in `text` or `files` only.
- Never send a guest's personal data.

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
