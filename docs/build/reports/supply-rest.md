# Report: stock and suppliers, the rest (`supply-rest`)

## 1. Branch and last commit

`claude/supply-rest`, code at `6f10d91d`: this branch with `claude/stage-5` merged at `2eb7dab6`. Only this report comes after it. `stage-5` has moved on since; a trial merge has no clashes, but the two together were not tested.

## 2. What a user can now do

Since the lead's last joining:

- A supplier's link ends after 90 days without use and when the supplier is switched off. The supplier reads that it has ended; the owner makes a new one.
- A supplier credit that only corrects a price now lowers what those goods cost (audit 3, fault 30).
- Choose a preferred and a backup supplier on "Compare prices" (7.16.9).
- Weigh an open bottle on the count sheet (7.14.10).
- Decide whether waste, meals, preparation and transfers may go below zero, and have a bill entered late cost again what was sold since its date (7.14.11).
- Consignment goods used and not yet billed show in the books as owed until the bill comes (7.16.10, now `done`). The rebate booking is covered by `rebate-to-books.test.ts`.

## 3. Proof

Run on `6f10d91d`:

```
$ pnpm lint                      no fixes needed
$ pnpm typecheck                 exit 0
$ pnpm db:reset && db:types      no change
$ npx vitest run                 391 files passed, 2 failed; 3009 tests passed, 2 failed
$ pnpm build                     exit 0
$ pnpm e2e --trace off           318 passed
$ bash deploy/test.sh            24 ok, "All good"
```

The two unit failures are not from this branch:

- `security/every-endpoint.test.ts`: four `/api/payments/...` addresses are in no list. It fails the same on untouched `stage-5` at `2eb7dab6`.
- `sync/chaos.test.ts`, one case: PostgreSQL ran out of connection slots under the full run. It passed when run again with the file above.

## 4. Not done

- The payments addresses above, for whoever owns payments.
- Bottle weights are typed; no scale was connected. The newest screens were looked at in English only, beyond the automated page checks.
- A late bill does not re-cost dishes made from a prepared item, or sales of branches other than the bill's. At a venue using the moving average it uses the last average the cloud sent.
- The consignment accrual is at the agreed price without VAT, and is booked by the nightly job, so it is up to a day behind.
- Still never tried for real: bill reader, email, WhatsApp, camera scanner, supplier link over the internet.

## 5. Changes outside `stock` and `purchasing`

| Where | Change |
| --- | --- |
| `packages/core/src/bottle.ts` | `openBottleQty` |
| `ledger` | Account 2015 and the consignment accrual in the nightly stock match (the lead assigned it) |
| `docs/CHECKLIST.md` | Rows 7.14.10, 7.14.11, 7.16.9, 7.16.10 and counts |

Contracts: optional `priceCuts` on `purchasing.supplier_credit_posted`; `belowZero` and bottle weights in stock; `savePreference` and `chosen` in purchasing. Migrations: 1310, 1311, 1359, 1360. No new dependencies.
