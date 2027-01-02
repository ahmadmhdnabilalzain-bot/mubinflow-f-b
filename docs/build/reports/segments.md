# Report: packs for special venues (`segments`)

**Final: every check below passed on commit `9ca5176`, which has `claude/stage-3` at `8dbc253` merged in.**

## 1. Branch and commit

`claude/segments`. The checks ran on `9ca5176`; the only commit after it is this report. `claude/stage-3` has moved on since `8dbc253` (17 commits when I finished) and those are not merged here. Not merged to `main`: the lead does that.

## 2. What a user can now do

Each pack shows only in a branch of its kind. How each works: `docs/modules/segments.md`.

- **Hotel outlet, beach club:** charge a bill to a room, use a package allowance, see what went to the hotel, book sunbeds on a map, sell day passes.
- **Catering:** note an inquiry, quote in versions, print it, take a deposit and later parts (each with its own tax invoice), fill a pick list and hire list.
- **Bakery:** take orders for a later day with design note, photo and deposit, see what to make, sell by weight, lower prices at the end of the day.
- **Buffet:** set prices per person with children by age or height, seat a party, watch its time.
- **Café:** see drinks waiting, write the name, print cup labels, record grinder waste.
- **Cloud kitchen:** tick each item into the bag, note the waiting rider, show riders what is ready.
- **Canteen:** prepaid and employer-paid meal plans, pay a bill from them, monthly bills.
- **Food truck, events:** open a branch for a day and close it.
- **Groups:** order from a central kitchen at transfer prices with a production plan, monthly franchise and marketing fees, locked menu.

## 3. Proof

```
$ pnpm lint
Checked 1241 files in 763ms. No fixes applied.
$ pnpm typecheck
tsc -p packages/core && ... && tsc -p apps/bridge && tsc -p apps/web && tsc -p .        (exit 0)
$ pnpm db:types
Wrote apps/api/src/platform/db-types.ts        (no diff)
$ npx vitest run
 Test Files  116 passed (116)
      Tests  1014 passed (1014)
$ pnpm build
✓ built        (exit 0)
$ pnpm e2e --trace off
  109 passed (6.8m)
```

Screens were looked at in English (desk) and Arabic (phone), from pictures taken during the browser journeys. That led to fixes: Arabic cup and bag options, "1 children", quantities reading backwards in Arabic. `pnpm shots` was not used for them, because the demo restaurant has no hotel, bakery and so on.

## 4. Not done

| Item | Why |
| --- | --- |
| A real hotel system (OPERA or other) | Needs the hotel's gateway address, client ID and secret, application key, hotel code and transaction codes. Only the practice system exists. **Never tried against a real one.** |
| A real scale | No device to try. `setScale` is the place. Typing works. |
| Café: cup and size matrix, milk swap, stamps | Not built here: they are the menu's options and the guests module's stamps. I did not test them as a café flow. |
| Cloud kitchen "no tables" | The Tables page still shows. Brands are shown on the bag, nothing else is per brand. |
| Food truck on mobile data, battery, cashless | Nothing special built or measured. Only the branch for a day. |
| Supplier of hired equipment | The server keeps it; the screen has no field. |
| Catering stock and ingredients | Events take nothing out of stock; the pick list holds dishes, not ingredients. |
| Sending a quotation by email or WhatsApp | Print only. |
| Central kitchen stock movement | Orders value and plan only; goods move with a stock transfer. |
| Giving back unused prepaid meal money | No screen or endpoint. |
| Importing meal accounts from a spreadsheet; export of the account list | Not built. |
| Guests booking sunbeds online | Staff only. |
| Demo restaurant | Only a weekend brunch was added. The other packs do not show in a restaurant, so they have no demo data. |
| The till's own "Room charge" without a hotel system | Still records a free-text note that the room page does not list. With a system connected it is hidden and refused. |

`apps/api/src/demo/demo.test.ts` took 88 s here before the `stage-3` merge, over the one-minute rule. Without my brunch it took 84 s. I did not time it again.

## 5. Changes outside the module

| Where | What |
| --- | --- |
| `web/shared/lib/route.ts` | `PageRoute.venues?: readonly VenueType[]`, `group?: boolean`, `fitsVenue(route, branch, branches)`. Used by `side-menu.tsx` and `routes.tsx`. |
| `common` texts | `errors.pack_off`. |
| `web/pages/pos/pay/page.tsx` | Shows `<PackPayActions checkId />` from `features/segments`. |
| ordering | `placeStaffOrder(ctx, StaffOrderInput): Promise<Order>`; `cancelOrder` exported. |
| payments | `guardTillMethod(guard)`, asked before every payment at the till; `payFromAccount(ctx, checkId, AccountPayment)`, `receivePayment(ctx, ReceivedMoney)`, `receiveForAccount(ctx, {paymentId, purpose, method, amountFils, referenceId, detail})`; `takeDeposit` exported. |
| catalog | `guardMenuChanges(guard)`, run before every change in `catalog/http/routes.ts` except sold out; `savePriceRule`, `archivePriceRule` exported. |
| identity | `createBranch`, `updateBranch` exported. |
| stock | `recordUsage` exported. |
| Wiring | `modules.ts`, contracts `index.ts`, `events.ts`, `permissions.ts`, `db-types.ts`. Migrations 2650 to 2654. |
| Demo | `demo/brunch.ts`, called from `demo/index.ts`. |

## 6. For the lead

0. Added at your request after the first run: a quotation has a "valid until" field and an expired one is accepted only after asking; the till's "Room charge" is closed where a hotel system is connected.
1. Ask a tax agent, before these are sold: do fees on a package meal belong to the outlet or the hotel; are service charge or municipality fee due on outside catering; is VAT due when a prepaid meal plan is topped up (here it is invoiced when eaten).
2. Buffet shows in every restaurant and hotel outlet, as you confirmed.
3. The central kitchen is chosen in a setting, not by venue type.
