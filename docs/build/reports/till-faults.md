# Report: till faults of the second audit

Branch `claude/till-faults`, started from `claude/stage-4` at `f1cf67a`.

## State

| Point | Fault | State |
| --- | --- | --- |
| 1 | Company bill over AED 10,000: card money on no bill (day 4, 3) | Fixed |
| 2 | Bill of 0 "is being paid right now" (day 3, 3; day 2, 6) | Fixed |
| 3 | Counter basket and pay screen without options (day 3, 4) | Not done |
| 4 | Portions left, refusal names the dish (day 3, 8) | Not done |
| 5 | "Close" on a receipt (day 5, 2) | Not done |
| 6 | PIN sign-in on a paired screen lands on it (day 5, 5) | Not done |
| 7 | Unsent basket at a table (checklist 7.1.7) | Not done |

## What was done

- **Fix needed to run anything:** `claude/stage-4` at `f1cf67a` did not start. The practise guard returned a wrapper
  without `implement.public`, which `segments` calls, so the server and every API test failed at boot.
- **Address before money:** a bill with a TRN company over AED 10,000 and no address refuses cash, card, online and
  account payments. The pay screen asks for name, TRN, address and emirate. The bill dialog has the same form and will
  not save such a company without an address.
- **Money already on no bill:** the card names the real reason, takes the address, then puts the money on the bill.
- **Bill of 0:** the pay screen offers "Close, nothing to pay", and removing the reward if one was used.

## Proof

Run on the code of points 1 and 2.

```
pnpm fix                 no fixes left
pnpm typecheck           no errors
pnpm build               built
npx vitest run apps/api/src/modules/{payments,ordering,tax,catalog} apps/api/test/security
                         Test Files 1 failed | 30 passed (31), Tests 1 failed | 327 passed (328)
npx playwright test e2e/payments.spec.ts --trace off
                         8 passed (company bill and bill of 0 in English and Arabic)
```

The one failing test is not from this branch: `every-endpoint.test.ts`, "keeps secrets as fingerprints or
encrypted", finds `segments.quote_send.link_key` as plain text and not on its list. Segments or security decides
whether it is listed with a reason or hashed. The test was not touched.

The tests in `payments/company-bill.test.ts` and the bill-of-0 journey were seen failing before the fix.

## Not proven, and open

- The whole test suite and the other browser journeys were not run.
- The old stuck state can no longer be reached through the screens; the tests write it into the database.
- The emirate is optional. E-invoicing needs it and will still say "data missing" without it.
- A guest paying such a bill by phone is told to ask staff; that sentence has no browser test.
