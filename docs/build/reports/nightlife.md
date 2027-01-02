# Report: nightlife

## 1. Branch and last commit

`claude/nightlife`. Code and proof are at `1e33bb60`, which includes `claude/stage-4` up to `73bc8a60`. The commit after it changes only this report.

## Third audit (passed on by the audit session)

Code and proof for this part are at `a13f0ddd` (includes `claude/stage-4` up to `73bc8a60`).

1. A drink token is one drink priced up to a limit in Night settings (AED 100 to start), never a bottle, a package or a line of several.
2. The door asks for the wristband number where the cover carries drink credit.
3. The night's Excel has cover, free drinks, walk-outs and what each promoter earned.

```
pnpm lint 1891 files, no fixes · typecheck 0 · db:types no diff
npx vitest run   Test Files  264 passed (264)   Tests  2332 passed (2332)
pnpm build       exit 0
pnpm e2e         200 passed (11.9m)
```

`deploy/test.sh` was not run again for this part; it passed on `1e33bb60`. The first two faults had tests that failed first; the Excel change has no test of its own.

`/purchasing/returnables` has no help text: help is only written for top-level pages, and nested ones show raw keys behind the "?" (the audit's finding, owned by help).

## Third round (lead's list)

- **A free drink and the minimum:** staff are told where the comp is given and in Night settings that it does not count towards a table's minimum spend.
- **7.13:** 17 done, 1 partly. Done now: a bottle package calls the floor to bring it out; the age prompt row was already met by the order screen's ID question. Every card approval code is kept with its amount, and a walk-out takes from each. 7.13.2 stays partly: connecting a card terminal needs an outside account.
- **7.14.13 Returnables:** `/purchasing/returnables`. Containers per supplier, held per branch. The deposit is a bill line "Container deposits" (an asset, not a cost). Giving back makes a claim on the supplier, taken off a bill or received into the bank or safe. A count writes off what is missing. A reminder comes for what stayed too long. Place agreed with supply-rest before building.

## Second audit, "Day 2" (previous round)

Both money faults fixed, each with a test that failed first: the minimum-spend top-up follows the bill until it is paid, and a comp after entry credit records the full drink and returns the credit. Also: unpaid covers on the shift screen and night report, VIP deposit on its booking, shisha session tied to its bill.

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

## 3. Proof (on `1e33bb60`)

```
pnpm lint        Checked 1891 files in 1353ms. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    no diff (git status clean)
npx vitest run   Test Files  264 passed (264)   Tests  2330 passed (2330)
pnpm build       exit 0
pnpm e2e         200 passed (11.8m)
deploy/test.sh   All good (install, backup, lost computer, new computer, update, update by itself)
```

The image was built here with `--network host` and the session proxy's certificate as the `ca` build secret.

## 4. Not done

- **Returnables:** a supplier credit note entered on the bill screen against the deposit line would book the same money twice (use "Deposit paid back"). Containers are not scanned or numbered one by one. On a phone the table scrolls sideways to its buttons.
- **Card hold with a real card:** no terminal or payment company is connected. Staff pre-authorise on their own terminal and type the code. A top-up keeps only the latest code.
- **Bottle presentation** (sparklers, calling staff) is not built.
- **Age prompt on the order screen** when alcohol is added: not built. The door and shisha prompts are.
- **A charged top-up or used credit on a line already paid** is not adjusted.
- **A debt collected after it was written off** has no screen; the accountant books it.
- Tickets are sold by staff only; nothing prints tickets or tokens.

## 5. Changes outside the module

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
