# Report: nightlife

## 1. Branch and last commit

`claude/nightlife`. Code and proof are at `e240dc80`, which includes `claude/stage-5` up to `6a308024`. The commit after it changes only this report.

## Since the fifth round

- **Money at the table:** no money is taken for a table short of its minimum until it is charged or a manager lets it go; discounts, price cuts, comps and tokens share one nightly limit.
- **Closing and card holds:** holds typed by hand show as unconfirmed; what is owed to the card terminal is kept on the server until somebody says it is done; tabs left from last night stop the drawer closing; a minimum moves with its bill.
- **Online tickets** with kinds, places and a door code. **Valet** with "bring my car". **Crowd** against the licence's number, **promoter** figures, and each **bottle** followed from the bar to the table.
- **Names in either language**, Arabic where there is Arabic, and a planned price change proven from menu to channels.
- **Random nights** (`apps/api/test/night-days.test.ts`, `MF_NIGHT_SEEDS`, `MF_NIGHT_ACTIONS`): tickets, door, promoters, minimums, deposits, bottle service, tabs with holds, moves, midnight, comps, walk-outs, valet and lost answers; then money, people, bottles against stock, commission, card terminal and books are compared to the fils. 1:3 run every time; 100:139 and 1000:1119 and 1100:1119 (140 actions) agreed by hand. Found and fixed, each test first:
  1. A second tap after a lost answer let a party in twice or poured a drink twice. The night screens now keep the key until the answer comes (`once` in `useAction`).
  2. "Same again", or a package added on the order screen, started no bottle hand-over.
  3. A walk-out ignored a table deposit the venue was holding and charged the full amount.
  4. Fault 266: a tab with no guest count could not move to a table with a minimum for each guest.
- **Pressed twice** (lead's findings, each red first, at 0, 80 and 200 ms): a second press let one more party in at the door (or hit what was under a closed dialog) and gave a second cloakroom ticket (#370); a plate already with the valet is now refused (#371); one card terminal code on two open tabs is asked about, and closing one no longer says to release the other's hold. Two taps on a drink are still two drinks.
- **E95** last orders, **E96** safe way home, **E97** cloakroom by code: done, see `docs/EXTRAS.md`.

## 2. What a user can now do

- **Owner:** plan a night, publish it once its permits are held, keep the guest list, promoters and hosts, VIP table minimums by night, bottle packages, and read the profit of the night.
- **Door (phone):** let in with wristbands, take back in, count out, refuse with a reason, log the ID seen (required if the venue says so), charge the cover on a normal bill. Headcount is live on every door.
- **Bar (dark screen):** tabs by name, card or table, a drink in two taps, "Same again", bottle packages with mixers, keep the rest of a bottle, entry credit, limited free drinks and tokens, walk-outs.
- **Floor:** VIP tables on the room plan with price, guest and remaining minimum; shisha sessions with coal rounds, seat limit and a pipe deposit; cloakroom, lost property, kept bottles.
- All of it works at a venue without internet.

Asked for after the first report, all done:

1. **Walk-out:** invoiced in full with full VAT; the unpaid rest is a debt, collected or written off as a bad debt. Followed to the VAT return and the trial balance in `nightlife.test.ts`.
2. **Bottle packages:** set menus the owner marks; one tap, mixers chosen, stock per bottle, counts to the minimum.
3. **VIP tables on the floor plan.**
4. **Shisha deposit:** returned, or kept as an invoiced sale.
5. **Drink prices for one night:** already there. Price rules take a first and last date and the screen shows both; no migration, one test added.
6. **Entry and top-up dishes** make themselves when Night settings are first opened, on a staff-only menu.
7. **ID at the door** can be required (off by default).
8. **`docs/CHECKLIST.md`:** 7.13 rows and counts updated (15 done, 3 partly).

Since then:

- **Owner:** sell tickets online, set the licence's crowd number, read what each promoter's guests spent and which bottles did not arrive.
- **Door and valet:** scan an online ticket; take a car in, and see who has asked for theirs.
- **Since the extras:** see which tables to tell before last orders; offer the venue's taxi on a bill with drinks and keep a car overnight; give a cloakroom ticket on the guest's own phone and find it by hook, number, wristband or scanned code.
- **Bar and till:** see tabs still open and what to do on the card terminal, settle a short minimum where the money is taken, move a tab to any table.

## 3. Proof

```
pnpm lint        Checked 3371 files. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    no diff after db:reset
npx vitest run   Test Files  2 failed | 621 passed (623)   Tests  4 failed | 4409 passed | 1 skipped (4414)
pnpm build       exit 0
pnpm e2e         609 passed, 14 failed (33.7m)
deploy/test.sh   All good (26 checks ok)
```

**None of the failures is in a nightlife file.** On a clean checkout of `stage-5` at `6a308024`, without this branch:

- the three `devices.test.ts` allergy printing tests fail the same way;
- 12 of the 14 browser failures fail too: camera-link (ar), children, food-law, guest-extras, iftar, ordering:32, outside-accountant (ar), payments:1294 (ar), phone-assistant (ar), profit-tonight (en, ar), unsure-bill (ar).

The other two browser failures (operator:225 en, ar: still "Loading" after 5 s) passed on this branch when run again (8 of 8). The fourth unit failure is `every-endpoint.test.ts`: `PUT /stock/recipe-book/:id/steps/:language` is not in the list of safe endpoints; it is not an endpoint of this package (not run on the clean copy).

## 4. Not done

- **Card hold with a real card:** no terminal or payment company is connected. Staff pre-authorise on their own terminal and type the code.
- **E10 valet, partly:** the guest's bill page does not link to the car page, and parking is not charged.
- **E95:** guests' own phones are not told about last orders.
- **E96:** no taxi company is connected, so nothing is booked by itself; the guest's bill page does not offer it.
- **E97:** reading the guest's code needs a scanner that types it; there is no camera reading.
- `night-days.test.ts` does not play last orders, cars left overnight or the cloakroom: none of them moves money.
- **E37 bottle on the way, partly:** the table is not scanned, and bottles added as single dishes are not followed.
- **Online tickets:** a guest cannot cancel by themselves, nothing is sent to their phone, and a branch with its own server cannot sell online.
- **Guests:** no subscriptions paid online; no outside reviews; campaign email was tried only with the practice sender.
- **Returnables:** containers are not scanned or numbered one by one.
- A charged top-up or used credit on a line already paid is not adjusted. A debt collected after it was written off has no screen.
- A table that ordered nothing and was let off its minimum has no bill to pay: the order is cancelled.

## 5. Changes outside the module

Since the fifth round:

- `ordering`: settle guards (`addSettleGuard`, `assertMaySettle`), `onGiveAway`, `openCovers`, a pay-by time.
- `payments`: `guardShiftClose`, `noteUnconfirmed`, a night venue's late money belongs to last night's open shift, `openTabsSeen` on closing.
- `contracts`: names "in either language" for dishes, sections, menus, options, branches and suppliers; Arabic names where read. `core`: `localTime`. Price change: `catalog.prices_changed`, `channels` resend. Notice kinds for nightlife. Public addresses for tickets and cars, masked in logs.
- `shared/api/hooks.ts`: `useAction(..., { once })`.
- Tests of the lead's money days: `Tally.noPayroll`, and a day with no shift has no count (`money-day/checks.ts`, `day.ts`).
- Since the extras: `compliance` exports `alcoholHours`; `ordering` exports `openBillIds`; public address `coat/...` masked in logs and listed in `features.ts`.
- Migrations `2260` to `2270`. `2264_nightlife_terminal_tasks` shares its number with `2264_nightlife_corrected_debt`; both stay. No new dependencies.

Fifth round:

- `floor`: `area.licensed`, `tablesOutsideLicence`. `compliance`: `alcoholLicensedAreasOnly`, export `alcoholOnlyInLicensedArea`. `ordering`: the area check on add, send, move. `catalog`: `pork_not_apart` is an error.
- `stock`: `ingredient.containsPork`, `place.keeps`, export `assertStorable`; `purchasing` receiving and transfers ask it.
- `guests`: meal plans and subscriptions. `payments`: `subscribe`, `renewSubscription`, `sellValue(..., { priced })`. Pages `pos/subscriptions`, `meal-plan/:token`.
- Migrations `2258`, `2259`, `1563`, `2121`. Security lists: the subscription link token; `meal-plan` links are masked in logs.

Fourth round:

- `guests`: recovery offers, cashback (`CASHBACK_REWARD`, `redeem(..., upToFils)`, `loyalty.cashbackFils`), segment `blocked`, campaign email (`application/email-campaigns.ts`, export `deliverCampaignEmails`, started with the server; `dueMessages` now gives phone messages only unless asked for `app` or `email`). Migrations `1560` to `1562`.
- `payments`: `PayView.loyalty.rewards[].amountFils`; a reward passes what is open on the bill.
- `features/ordering`: `find-guest.tsx`, `order-action.ts`, the "Guest" button and guest cards on the order screen. `pages/print/guest-cards` prints one guest's card.
- `purchasing/application/bills.ts`: a credit on a deposit line is checked against recorded containers. `docs/PLAN.md`: the VAT question on deposits.

Third round:

- `purchasing` (agreed with supply-rest): new `application/returnables.ts`, `domain/returnables.ts`, `returnables.test.ts`, page `pages/console/purchasing/returnables`; added lines in routes, index (daily schedule), contracts (six endpoints, event `purchasing.returnable_moved`, expense account `returnables`), notice kind `purchasing.returnables_due`, locales, `docs/modules/purchasing.md`.
- `ledger`: accounts 1610, 1620, 6906; handler `ledger.returnable`; bill account `returnables`.
- `demo/storeroom.ts`: two kinds of container. `e2e/returnables.spec.ts`. `docs/CHECKLIST.md` rows and counts.
- Migrations `1380` (purchasing), `2257` (card holds). The stock and ledger numbers given were not needed.

New in this round:

- `ordering/index.ts`: `onOrderChanged(name, (ctx, orderId) => Promise<void>)` (new, called inside `touched`, never recursing for the same order) and exports `setPrice`.
- `payments/index.ts`: `referToDeposits(name, (ctx, orderId) => Promise<string[]>)` (new) and exports `openDeposits`.
- `pages/pos/shift/page.tsx` shows `features/nightlife/unpaid-covers.tsx`.
- Migrations `2254` (credit log allows giving back), `2255` (deposit on a booking), `2256` (two indexes).

Earlier rounds:

- `ordering/index.ts` also exports `openOrder`, `addLines`, `setTables`, `cancelOrder`, `removeLine` and `repeatAndSend(ctx, orderId)`. `settleShort`, added in the first round, is removed again.
- `payments/index.ts` also exports `startCard`, `cardResult`, `takeDeposit`, `takePayment`, `refundDeposit`, and two new ones: `chargeToAccount(ctx, checkId, { paymentId, amountFils, detail })`, `receiveOnAccount(ctx, { paymentId, method, amountFils, referenceId, detail })`.
- `catalog/index.ts` exports `ensureHouseItems(ctx, menu, items)` (new). `compliance/index.ts` exports `addIdCheck`.
- `ledger`: account `bad_debts` (6905) and a handler for `nightlife.debt_written_off`; text `memo.bad_debt`.
- `packages/uae-rules`: `doorAge`, `BAD_DEBT_RELIEF`, `reliefFrom`.
- `shared/ui/button.tsx`: danger text is `text-surface` (contrast on the night theme).
- `features/ordering`: spend meter on the order screen, "Night" in `PosHeader`. The demo seed calls `holdTonight`.
- Migrations `2250`, `2251`, `2252`. No new dependencies.

## 6. For the lead

- **`stage-5` itself is not green:** see section 3. Fifteen failing tests there need their owners.
- Other screens that add something on each tap may book it twice after a lost answer; `once` fixes it in one line.
- **VAT on container deposits** is not decided by the system: it books what the supplier's bill says. A tax agent should say whether a refundable deposit carries VAT.
- **A comp at a table under its minimum** does not lower what the table pays: the top-up covers it. Say if a comp should count towards the minimum instead.
- A top-up that has shrunk to nothing stays on the bill as a line of AED 0.00, so it can grow back.
- **VAT rule not verified:** the FTA and legislation sites were blocked here. The bad-debt relief conditions come from search summaries and are marked `reported`. A tax agent should confirm them.
- **VAT on a kept shisha deposit** is charged. That is the cautious reading, not a researched rule.
- **Returning a shisha deposit** needs the refund permission or a manager's PIN, as other deposit refunds do. A venue may find that slow for every pipe.
- **RAK door age:** 21 unless the owner ticks the reported 18.
- The checklist's venue-type table (PLAN section 4) was not recounted.
