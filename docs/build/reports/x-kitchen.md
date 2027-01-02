# Report: x-kitchen (E49, E63, E61, E46, E62, E64)

Branch `claude/x-kitchen`, joined with `claude/stage-5`.

## What a user can now do

| Extra | What it does |
| --- | --- |
| E49 Maghrib | Switch on under Settings, Order rules. A guest ordering ahead of a booking picks "Maghrib (iftar)". Sunset is worked out without a connection; a typed official time wins and moves food not yet started. The kitchen and table screens count down; `/pos/iftar` is for runners |
| E63 Thaw and prepare | `/pos/prep-plan`: what to take out of the freezer and what to make ahead, today or tomorrow, ticked by name. Excel and print |
| E61 Right plate | The kitchen screen's recipe card shows the finished plate and the steps in the cook's language (typed in the recipe book) |
| E46 Children first | A dish marked for children is cooked first; the rest of the table's food follows. Guests get a picture view of those dishes |
| E62 Frying oil | Baskets counted from fried dishes sold, change due, change and check written down |
| E64 Yield test | Weigh in and out; one press puts the share into every dish cost |

## Proof

PROOF_LINES

## Not done

- E49: only orders paid ahead with a booking. Walk-ins and shop pick-up are not offered Maghrib. Calculated sunset checked only against published Dubai times (within 2 minutes).
- E63: no weather. Prepared items without recorded batches are not listed. What already lies thawing is unknown.
- E61: no machine translation. Options and prepared items have no card steps. Recipe cards stay off until the branch switches them on.
- E46: a later round from the same table is not held back. No picture view on the waiter's screen.
- E62: which fryer a portion went into is not known, so fried portions are shared evenly.
- E64: trim with its own use is not valued.
- The staff-language texts I added (seven languages) are machine-made and want a native reader.
- No demo-restaurant data was added for these six, so `pnpm shots` of the demo does not show them. Screens were looked at through the browser journeys.

## Changes outside one module

- `packages/core`: `sunsetAt(date, place)` (`sun.ts`).
- Exports: ordering `iftarAt`, `readIftar`, `saveIftar` (for the Ramadan switch E34); catalog `childrenDishes(ctx, ids)`, `friedDishes(ctx)`; stock `plateGuide(ctx, menuItemId, method, language)`; purchasing's `eventNeeds` and `calendarOf` are now shared inside the module.
- Reservations' order-ahead takes `atMaghrib`.
- Migrations 3390 to 3396.

## For the lead

- The recipe steps and the yield share are the company's, not a branch's.
- E63 lives in purchasing, beside the order proposal whose figure it reuses.
