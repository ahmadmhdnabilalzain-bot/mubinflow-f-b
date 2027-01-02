# Report: packs for special venues (`segments`)

**Second round: the lead's follow-on list, done. One test fails, and it fails on `claude/stage-4` by itself (see section 3).**

## 1. Branch and commit

`claude/segments`, checks run on `98e3c0d`, which holds `claude/stage-4` up to `cf3a721` and `claude/insights` up to `f94c7c5` (for the shared email sender; merged here, not by the lead yet). The commits after it are this report. Not merged to `main`.

## 2. What a user can now do

Each pack shows only in a branch of its kind. How each works: `docs/modules/segments.md`.

- **Hotel outlet, beach club:** charge a bill to a room, use a package allowance, see what went to the hotel, book sunbeds on a map, sell day passes. Guests book and pay online.
- **Catering:** note an inquiry, quote in versions, print it or send it by email or WhatsApp to a page where the client accepts, take a deposit and later parts (each with its own tax invoice), fill a pick list and hire list, take the dishes' ingredients from stock, see cost and profit.
- **Bakery:** orders for a later day with design note, photo and deposit, what to make, sale by weight, end-of-day prices.
- **Buffet:** prices per person with children by age or height, seat a party, watch its time.
- **Café:** name on the cup from the counter, cup labels, drinks in order number, grinder waste.
- **Cloud kitchen:** no table pages, a board by brand, tick each item into the bag, rider waiting.
- **Canteen:** prepaid and employer-paid plans, monthly bills, unused money given back, accounts from a sheet, export.
- **Food truck, events:** open a branch for a day and close it.
- **Groups:** order from a central kitchen with a production plan; sending moves the stock to the branch. Monthly franchise and marketing fees.
- **Showing the product:** `pnpm seed cafe|hotel|bakery|nightclub|restaurant`.

## 3. Proof

```
$ pnpm lint
Checked 1625 files. No fixes applied.
$ pnpm typecheck                     (no errors)
$ pnpm db:types                      (no diff)
$ npx vitest run
 Test Files  1 failed | 186 passed (187)
      Tests  1 failed | 1883 passed (1884)
$ pnpm build
✓ built
$ pnpm e2e --trace off
(still running when this was committed; the result follows in the next commit)
```

**The failing test** is `every-endpoint.test.ts` "keeps secrets as fingerprints or encrypted": `purchasing.order_send.link_key` is stored as plain text. Run on a clean copy of `claude/stage-4` at `cf3a721` it fails the same way, and on `claude/insights` too. It is purchasing's column, so I left it and did not touch the test. Either seal it (new migration and `purchasing/application/sending.ts`) or list it there with its reason.

## 4. Not done

| Item | Why |
| --- | --- |
| A real hotel system (OPERA or other) | Needs the hotel's gateway address, client ID and secret, application key, hotel code and transaction codes. Only the practice system exists. **Never tried against a real one.** |
| Real email, WhatsApp, payment company, scale, label printer | Only the test senders and practice devices were used. |
| Food truck on mobile data, battery, cashless | Nothing special built or measured. |
| Supplier of hired equipment | The server keeps it; the screen has no field. |
| Brand on the kitchen ticket | Cloud kitchen brands show on the bag and the brand board only. |

## 5. Changes outside the module

| Where | What |
| --- | --- |
| `web/shared/lib/route.ts` | `PageRoute.venues`, `group`, `needsTables`, `elsewhere`; `fitsVenue`, `hasTables`. Used by `side-menu.tsx`, `routes.tsx`, `pos-header.tsx`. |
| `web/pages/pos` | `pay`: pack pay actions. `counter`: name for the cup. New `brands`. |
| ordering | `placeStaffOrder` (with `payBy`, so an unpaid online booking expires), `cancelOrder` exported. |
| payments | `guardTillMethod`, `payFromAccount`, `receivePayment`, `receiveForAccount`, `takeDeposit`, `returnStoredMoney`. |
| catalog, identity | `savePriceRule`, `archivePriceRule`, `createBranch`, `updateBranch` exported. |
| stock | `recordUsage`, `jobNeeds`, `jobCost`, `useForJob`, `createTransfer`, `moveTransfer` exported. |
| inbox | Text kind `quotation`; `canSendQuotations`, `sendQuotationLink`. |
| Demo | `demo/brunch.ts`, `demo/venues.ts`; `demo/index.ts` now delivers events after the weekly summaries (joining `insights` left six alerts undelivered). |
| Scripts | `cli.ts` `seed [kind]`; `scripts/shots.ts` takes `MF_SHOTS_EMAIL`. |
| Migrations | 2650 to 2659. 2655 to 2659 are new since you joined the branch. |
| Checklist | My rows of `docs/CHECKLIST.md` and the counts they change. |

## 6. For the lead

1. The franchise menu lock I built first is gone: your company-wide permissions already close the menu to franchisee staff. Its column `lock_menu` is left unused.
2. Ask a tax agent before these are sold: do fees on a package meal belong to the outlet or the hotel; are service charge or municipality fee due on outside catering; is VAT due when a prepaid meal plan is topped up (here it is invoiced when eaten).
3. The central kitchen is chosen in a setting, not by venue type.
