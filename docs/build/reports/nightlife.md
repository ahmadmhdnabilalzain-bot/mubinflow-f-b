# Report: nightlife

## 1. Branch and last commit

`claude/nightlife`. Code and proof are at `90f6b45e`, which is `claude/stage-5` with this branch merged into it. The commit after it changes only documents.

## Fourth round (lead's list on stage-5)

1. **Third audit:** the token now also spends the money limit of the manager who made it, like a comp. The wristband and Excel faults were already fixed (previous round); the Excel rows now have a unit test, written after the fix, so it never failed first. Everything else below had a failing test first, except the guest screens, which have browser journeys written with them.
2. **Double booking:** a supplier credit note on a deposit line is taken only for containers that never came. For recorded ones it is refused.
3. **7.12 Guests:** 12 done, 2 partly.
   - Done now: "Guest" on the order screen and one tap, or the guest's own printed card and a barcode reader (7.12.2); cashback (7.12.7); campaigns by email (7.12.9); a do-not-serve list (7.12.11).
   - 7.12.12: answering a bad review can give credit for next time. Still partly: reviews on outside sites need those accounts.
   - 7.12.13: still partly, no subscriptions. Renewing by itself needs a payment company that can charge a saved card, and passes are guest-money's files. Guest-money answered after the run: subscriptions, campaign email and cashback were not theirs. The lead has since given subscriptions to this package; they are the next round.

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

## 3. Proof (on `90f6b45e`)

```
pnpm lint        Checked 2177 files in 1315ms. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    no diff (git status clean)
npx vitest run   Test Files  330 passed (330)   Tests  2649 passed (2649)
pnpm build       exit 0
pnpm e2e         265 passed (15.4m)
deploy/test.sh   All good (23 checks ok)
```

## 4. Not done

- **Guests:** no subscriptions; no outside reviews; a guest is on an order, not on one seat; their card needs a barcode reader, not a camera. Campaign email was tried only with the practice sender.
- **Returnables:** a supplier credit note entered on the bill screen against the deposit line would book the same money twice (use "Deposit paid back"). Containers are not scanned or numbered one by one. On a phone the table scrolls sideways to its buttons.
- **Card hold with a real card:** no terminal or payment company is connected. Staff pre-authorise on their own terminal and type the code. A top-up keeps only the latest code.
- **Bottle presentation** (sparklers, calling staff) is not built.
- **Age prompt on the order screen** when alcohol is added: not built. The door and shisha prompts are.
- **A charged top-up or used credit on a line already paid** is not adjusted.
- **A debt collected after it was written off** has no screen; the accountant books it.
- Tickets are sold by staff only; nothing prints tickets or tokens.

## 5. Changes outside the module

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

- **VAT on container deposits** is not decided by the system: it books what the supplier's bill says. A tax agent should say whether a refundable deposit carries VAT.
- **A comp at a table under its minimum** does not lower what the table pays: the top-up covers it. Say if a comp should count towards the minimum instead.
- A top-up that has shrunk to nothing stays on the bill as a line of AED 0.00, so it can grow back.
- **VAT rule not verified:** the FTA and legislation sites were blocked here. The bad-debt relief conditions come from search summaries and are marked `reported`. A tax agent should confirm them.
- **VAT on a kept shisha deposit** is charged. That is the cautious reading, not a researched rule.
- **Returning a shisha deposit** needs the refund permission or a manager's PIN, as other deposit refunds do. A venue may find that slow for every pipe.
- **RAK door age:** 21 unless the owner ticks the reported 18.
- The checklist's venue-type table (PLAN section 4) was not recounted.
