# Report: packs for special venues (`segments`)

## 1. Branch and commit

`claude/segments`. **Draft: the final checks are still running, so nothing here counts as proven yet.** `claude/stage-2` at `0426882` is merged in. Not merged to `main`: the lead does that.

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
Checks still running. Their output goes here.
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
| Quotation "valid until" | The server keeps it; the form does not ask and accepting does not check it. |
| Supplier of hired equipment | The server keeps it; the screen has no field. |
| Catering stock and ingredients | Events take nothing out of stock; the pick list holds dishes, not ingredients. |
| Sending a quotation by email or WhatsApp | Print only. |
| Central kitchen stock movement | Orders value and plan only; goods move with a stock transfer. |
| Giving back unused prepaid meal money | No screen or endpoint. |
| Importing meal accounts from a spreadsheet; export of the account list | Not built. |
| Guests booking sunbeds online | Staff only. |
| Demo restaurant | Only a weekend brunch was added. The other packs do not show in a restaurant, so they have no demo data. |
| The till's own "Room charge" button | Records a note and does not reach the hotel system. "Charge to a room" does. |

`apps/api/src/demo/demo.test.ts` takes 88 s here, over the one-minute rule. Without my brunch it took 84 s.

## 5. Changes outside the module

| Where | What |
| --- | --- |
| `web/shared/lib/route.ts` | `PageRoute.venues?: readonly VenueType[]`, `group?: boolean`, `fitsVenue(route, branch, branches)`. Used by `side-menu.tsx` and `routes.tsx`. |
| `common` texts | `errors.pack_off`. |
| `web/pages/pos/pay/page.tsx` | Shows `<PackPayActions checkId />` from `features/segments`. |
| ordering | `placeStaffOrder(ctx, StaffOrderInput): Promise<Order>`; `cancelOrder` exported. |
| payments | `payFromAccount(ctx, checkId, AccountPayment)`, `receivePayment(ctx, ReceivedMoney)`, `receiveForAccount(ctx, {paymentId, purpose, method, amountFils, referenceId, detail})`; `takeDeposit` exported. |
| catalog | `guardMenuChanges(guard)`, run before every change in `catalog/http/routes.ts` except sold out; `savePriceRule`, `archivePriceRule` exported. |
| identity | `createBranch`, `updateBranch` exported. |
| stock | `recordUsage` exported. |
| Wiring | `modules.ts`, contracts `index.ts`, `events.ts`, `permissions.ts`, `db-types.ts`. Migrations 2650 to 2654. |
| Demo | `demo/brunch.ts`, called from `demo/index.ts`. |

## 6. For the lead

1. Ask a tax agent, before these are sold: do fees on a package meal belong to the outlet or the hotel; are service charge or municipality fee due on outside catering; is VAT due when a prepaid meal plan is topped up (here it is invoiced when eaten).
2. Buffet shows in every restaurant and hotel outlet, as there is no "buffet" venue type. Say if it should need a switch.
3. The central kitchen is chosen in a setting, not by venue type.
