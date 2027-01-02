# Report: stock and suppliers, the rest (`supply-rest`)

## 1. Branch and last commit

`claude/supply-rest`, code at `872f611d`: this branch with `claude/stage-5` merged at `d293ce84`. Only this report comes after it.

## 2. What a user can now do

Since the lead's last joining:

- A supplier's link ends after 90 days without use and when the supplier is switched off. The supplier reads that it has ended; the owner makes a new one.
- A supplier credit that only corrects a price now lowers what those goods cost, so the nightly stock value agrees with the books (audit 3, fault 30).
- Choose a preferred and a backup supplier on "Compare prices"; suggestions, tonight's order and requests follow the choice (7.16.9).
- Weigh an open bottle on the count sheet (7.14.10). The full and empty weights are set on the ingredient.
- Decide whether waste, meals, preparation and transfers may go below zero (7.14.11). Sales always may.
- A bill entered late costs again what was sold since its date; dish and job costs show it (7.14.11).

7.16.10 stays `partly`: rebates are now booked by accounts-rest's work; used, unbilled consignment has no accrual in the books.

## 3. Proof

On `872f611d`, the final code:

```
$ pnpm lint                      no fixes needed
$ pnpm typecheck                 exit 0
$ pnpm db:reset && db:types      no change
$ npx vitest run                 379 files passed, 1 failed; 2842 tests passed, 3 failed
$ pnpm build                     exit 0
```

The 3 failures are `apps/api/test/money-days.test.ts` seeds 7, 10 and 11 (drawer 10 fils off; a refund differing from its announcement). The same three fail on untouched `stage-5` at `d293ce84`.

On `3af06de0`, one merge earlier (`stage-5` at `c9f8f650`); not repeated on the final code:

```
$ npx vitest run                 375 files, 2811 tests passed
$ pnpm e2e --trace off           299 passed, 5 failed
$ bash deploy/test.sh            24 ok, "All good"
```

- Four browser failures also happen on untouched `stage-5` at `c9f8f650`: `identity.spec` "a lost password..." and "every screen is accessible" (en, ar), and `insights.spec` "a person chooses how alerts reach them".
- The fifth, `phone-orders.spec` "a caller orders a delivery", passed 3 times alone on this branch and failed once in the full run.
- The weigh field and the "Buy from" column were looked at in screenshots (English).

## 4. Not done

- The tests above that fail on the base.
- Bottle weights are typed; no scale was connected. The new screens were not looked at in Arabic beyond the automated page checks.
- A late bill does not re-cost dishes made from a prepared item, or sales of branches other than the bill's. At a venue using the moving average it uses the last average the cloud sent.
- No accrual for consignment used and not yet billed.
- Still never tried for real: bill reader, email, WhatsApp, camera scanner, supplier link over the internet.

## 5. Changes outside `stock` and `purchasing`

| Where | Change |
| --- | --- |
| `packages/core/src/bottle.ts` | `openBottleQty` |
| `docs/CHECKLIST.md` | Rows 7.14.10, 7.14.11, 7.16.9, 7.16.10 and counts |

Contracts: optional `priceCuts` on `purchasing.supplier_credit_posted`; `belowZero` and bottle weights in stock; `savePreference` and `chosen` in purchasing. Migrations: 1310, 1311, 1359, 1360. No new dependencies.
