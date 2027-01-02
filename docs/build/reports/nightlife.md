# Report: nightlife

## 1. Branch and last commit

`claude/nightlife`. Code and proof are at `0d9e4ba7`, which includes `claude/stage-4` up to `1da2071b`. The commit after it changes only this report. `stage-4` has since moved to `980f6765` (three commits: a browser test, the security list, a handover), not merged.

## Second audit, "Day 2"

Both money faults are fixed, each with a test that failed first (bill 2,000 where 1,600 was due; a cancelled top-up stayed "charged"; a comp on a credit-paid drink was refused).

1. **Minimum spend:** the top-up follows the bill until money is taken for it. It shrinks when the table orders more, returns when a drink is cancelled, and can be charged again after a manager takes it off. Leaving short raises the notice. Charging asks first.
2. **Comp after entry credit:** the full drink is recorded against the nightly limit and the credit it no longer needs goes back to the wristband. The same happens when a credit-paid drink is cancelled.
3. **Unpaid covers** of people inside show on the shift screen and in the night report.
4. **VIP deposit** is taken on the booking and offered first on that table's bill.
5. **Shisha session** is tied to a bill, shows whether the pipe is on it, and tells the manager if it ends uncharged.

Also since the last report: nightlife asks the ID question on packages, VIP tables, shisha orders and tokens, and the door's answer travels with a wristband (single-person admissions only).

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

## 3. Proof (on `0d9e4ba7`)

```
pnpm lint        Checked 1860 files in 1142ms. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    no diff (git status clean)
npx vitest run   Test Files  253 passed (253)   Tests  2278 passed (2278)
pnpm build       exit 0
pnpm e2e         1 failed, 194 passed (12.3m)
```

**Not all green.** `e2e/ordering.spec.ts:184` ("a lost answer does not order twice") fails: `getByText(/^Wanted at /)` matches two elements while the page changes. It also failed 3 runs in 4 on a clean checkout of `stage-4` at `1bb8a1b2`, without my new commits. `ordering.spec.ts:439` failed once there too.

## 4. Not done

- **Card hold with a real card:** no terminal or payment company is connected. Staff pre-authorise on their own terminal and type the code. A top-up keeps only the latest code.
- **Bottle presentation** (sparklers, calling staff) is not built.
- **Age prompt on the order screen** when alcohol is added: not built. The door and shisha prompts are.
- **A charged top-up or used credit on a line already paid** is not adjusted.
- **A debt collected after it was written off** has no screen; the accountant books it.
- Tickets are sold by staff only; nothing prints tickets or tokens.

## 5. Changes outside the module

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

- **A comp at a table under its minimum** does not lower what the table pays: the top-up covers it. Say if a comp should count towards the minimum instead.
- A top-up that has shrunk to nothing stays on the bill as a line of AED 0.00, so it can grow back.
- **VAT rule not verified:** the FTA and legislation sites were blocked here. The bad-debt relief conditions come from search summaries and are marked `reported`. A tax agent should confirm them.
- **VAT on a kept shisha deposit** is charged. That is the cautious reading, not a researched rule.
- **Returning a shisha deposit** needs the refund permission or a manager's PIN, as other deposit refunds do. A venue may find that slow for every pipe.
- **RAK door age:** 21 unless the owner ticks the reported 18.
- The checklist's venue-type table (PLAN section 4) was not recounted.
