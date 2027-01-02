# Report: packs for special venues (`segments`)

**Fourth round: groups with many branches (7.17), the three partly done packs (7.22), own drivers (7.10) and a played day of a 12-branch group. The section below on it comes first; the rounds before it follow.**

## Fifth round: 7.11.7, 7.17.8, 7.22.7

Checks on `ca74dfb0`, which holds `claude/stage-5`.

- **Private events, every venue** (`/private-events`, reservations part of a plan): a room or area held once, inquiry, quotation, deposit, final invoice. Catering stays under its own part of a plan. Open: the table diary does not block the held room.
- **Store room:** a branch of kind `store`; what it sends to an outlet is received at once, by the server that runs the outlet. An outlet asks and the store sends; it cannot take by itself.
- **Data on a mobile line:** about 540 KB to open the till, 45 to 60 KB a sale (`e2e/data-use.spec.ts` holds it under 2 MB and 300 KB). Battery use needs a real phone.
- Migration 2665.

```
$ pnpm lint        Checked 2253 files. No fixes applied.
$ pnpm typecheck   (no errors)
$ npx vitest run
 Test Files  366 passed (366)
      Tests  2770 passed (2770)
Final run on ca74dfb0: `pnpm build` ok, browser tests 293 passed (16.4m), image built, `deploy/test.sh` "All good". Vitest 366 files, 2770 tests passed; lint and typecheck clean.
```

## Fourth round

`claude/segments`, checks run on `bbb50e97`.

**After the third audit (on `claude/stage-5`):** paying from a package needs the manager's approval; online sunbed prices include every charge; packages can leave dishes out, cap a bill, keep hours and have a child rate; a child's pass is told from an adult's; a package counts on the day the meal was ordered and refunds go back to that day; money given back shows as a minus with date and invoice; `spotItemIds` lets guest menus leave off what is sold only by booking. Migrations 2663 and 2664. The proof for this is at the end of the section.

**What a user can now do**
- **Driver, on the phone** (`/pos/my-deliveries`): start and end work, leave with all ready orders, map, call, collect, deliver with a name or picture (can be required), or say why not.
- **Dispatcher:** give a driver change from a drawer and take it back with the cash, set pay per trip and per hour and read the report, see the proof.
- **Head office** (`/head-office`): branch groups, an area manager for a group, new prices from a date, franchise visits with a score, stock and losses of every branch side by side.
- **Kitchen:** a ticket names its brand, on screen and paper. The central kitchen can send every waiting order at once.
- **Food truck:** cards only, no cash.

**Proof**

```
$ pnpm lint        Checked 1899 files. No fixes applied.
$ pnpm typecheck   (no errors)
$ pnpm db:types    (no diff)
$ npx vitest run
 Test Files  264 passed (264)
      Tests  2331 passed (2331)
$ pnpm build       (exit 0)
$ pnpm e2e --trace off
  199 passed, 2 failed (people rota and bill scanning, not changed here; the next full run, on `168d27a2`, passed 265 of 265)
$ docker build -f deploy/Dockerfile -t mubinflow:test .   (exit 0, run on 1207cb88)
$ bash deploy/test.sh mubinflow:test                       All good
```

**The day of 12 branches, 3 brands and one central kitchen** (`e2e/group-day.spec.ts`; `MF_LOOK=<folder>` keeps pictures and timings). Every screen tried opened in about a second or less. Corrected: the kitchen had to send eleven orders one by one; the home page spread a button for each branch over three rows; the three franchised branches were lost among the company's own. The three brands exist in that day but have no menus of their own: brands on tickets and profit are proven in `apps/api/test/brands-one-kitchen.test.ts`.

**Checklist rows not finished, each with what it waits for**
- 7.17.8: two branches drawing on one store room. A venue server may not write another branch's stock, so it needs a design decision.
- 7.22.5: a hotel's OPERA (OHIP) credentials.
- 7.22.7: a real phone on a mobile network, to measure data and battery.

**Not done otherwise**
- The list of franchise visit questions has no screen to edit it (the endpoint exists).
- Roll-outs change prices only.
- Franchise fees are worked out, not invoiced between legal entities: I asked the operator session how its entities are modelled and have no answer. I also asked ordering-faults about couriers and have no answer; a courier delivery has no driver of ours, so float and pay never include it.
- The phone gives no live position and no route order.

**Changed outside my packs:** channels (drivers), payments (`useDrawer` exported), ordering (brand on `Ticket`), devices (brand on the paper ticket), stock (`variance` exported), insights (branch list on the home page when there are more than six), help texts, `features.ts`. Migrations 2380 (channels) and 2662 (segments).

**Proof after the audit fixes, on `c55f65c0`:**

```
$ pnpm lint        Checked 2190 files. No fixes applied.
$ pnpm typecheck   (no errors)
$ npx vitest run
 Test Files  336 passed (336)
      Tests  2664 passed (2664)
$ pnpm e2e --trace off
  271 passed (15.5m)
$ docker build -f deploy/Dockerfile -t mubinflow:test .   (exit 0)
$ bash deploy/test.sh mubinflow:test
  All good
```

`claude/stage-5` holds two migrations with the same number three times (1102, 1354, 1553). None is from this package.

## 1. Branch and commit

`claude/segments`, checks run on `cf11d69b`, which holds `claude/stage-4` up to `9196f05d`. `claude/stage-4` has moved on since and those commits are not merged here. Not merged to `main`.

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
$ pnpm lint        Checked 1883 files. No fixes applied.
$ pnpm typecheck   (no errors)
$ pnpm build       (exit 0)
$ npx vitest run
 Test Files  261 passed (261)
      Tests  2321 passed (2321)
$ pnpm e2e --trace off
  197 passed (11.6m)
```

Faults fixed, each tested in `catering.test.ts`, `hotel.test.ts` or `e2e/segments.spec.ts`: asking again after a correction or credit note (1), package refund sent to the room (2), dead invoice link (5), no buyer emirate (6), refunded sunbed stays booked (7), Excel telling reception to type package meals (8), refused charge offered after a refund (9), guests counted per part (10), tip on a room charge, Arabic names on lists, room total with refused charges (11). The tip field has no browser test of its own.

## 4. Not done

| Item | Why |
| --- | --- |
| Fault 10, second half: "Deposit:" lines show as dishes in Home's best and slowest sellers | The line's type decides the revenue account, so it was not changed. Insights would have to leave these lines off its lists. |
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
| Guest pages | `app/routes.tsx`: the plan is not asked for a signed-out visitor (the lead fixed the same). |
| Demo | `demo/brunch.ts`, `demo/venues.ts`; `demo/index.ts` now delivers events after the weekly summaries (joining `insights` left six alerts undelivered). |
| Scripts | `cli.ts` `seed [kind]`; `scripts/shots.ts` takes `MF_SHOTS_EMAIL`. |
| Migrations | 2650 to 2659. 2660 and 2661 are the audit fixes. |
| Checklist | My rows of `docs/CHECKLIST.md` and the counts they change. |

## 6. For the lead

1. The franchise menu lock I built first is gone: your company-wide permissions already close the menu to franchisee staff. Its column `lock_menu` is left unused.
2. Ask a tax agent before these are sold: do fees on a package meal belong to the outlet or the hotel; are service charge or municipality fee due on outside catering; is VAT due when a prepaid meal plan is topped up (here it is invoiced when eaten).
3. The central kitchen is chosen in a setting, not by venue type.
