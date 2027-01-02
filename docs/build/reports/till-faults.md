# Report: till faults of the second audit

Branch `claude/till-faults`, started from `claude/stage-4` at `f1cf67a`. All seven points are built.

## What was done

| Point | Fault | Now |
| --- | --- | --- |
| 1 | Company bill over AED 10,000: card money on no bill | Cash, card, online and account payments are refused until the address is there. The till asks for it. Money already stuck names the reason and can be put on the bill |
| 2 | Bill of 0 "is being paid right now" | "Close, nothing to pay" on the pay screen |
| 3 | No size or milk at the counter | The basket lists every choice; the pay screen lists the items |
| 4 | Running short | The refusal names the dish and the number left, in the reader's language, above the button. The tiles already showed the number; a test now holds that |
| 5 | "Close" on a receipt does nothing | Goes back to where the person was, or to the till |
| 6 | PIN sign-in lands on an empty page | A till opens the till, a waiter phone the tables, a kitchen screen the kitchen, a door screen the door |
| 7 | Unsent basket invisible to others | Tables and order screens say whose and how many items. The items stay on the device |

## Changes outside the till

- `claude/stage-4` at `f1cf67a` did not start: the practise guard dropped `implement.public`, which `segments` calls.
  Fixed in `ordering/http/practice-guard.ts` (the lead has a fix of their own: expect a small conflict).
- `ordering`: migration `2170_ordering_unsent_baskets.sql`, `PUT /ordering/orders/:id/unsent`, `unsent` on orders and
  board, `buyerAddressMissing`, `buyer` and full lines on `checkForPayment`, `setBuyer` refuses a company without its
  address over the limit.
- `catalog`: the "sold out" refusal also carries the Arabic name and the number left.
- `uae-rules`: `needsBuyerAddress`.
- Three browser tests asserted the old landing page after sign-in ("Hello Sara"). They now assert the screen the person
  is taken to (`ordering`, `devices`, `identity` specs).

## Proof

Run on the final code.

```
pnpm fix              no fixes left
pnpm typecheck        no errors
pnpm build            built
npx vitest run        Test Files 4 failed | 195 passed (199), Tests 5 failed | 1953 passed (1958)
npx vitest run apps/api/src/modules/{payments,ordering,catalog,tax} apps/api/test/security
                      Tests 1 failed | 331 passed (332)
npx playwright test e2e/{payments,ordering,identity,devices,tax}.spec.ts --trace off
                      46 passed
pnpm seed, pnpm shots /pos /pos/counter /pos/till /pos/doubts    looked at
```

The five failures are the same, message for message, on `f1cf67a` with only the start fix:

| Test | What it says | Whose |
| --- | --- | --- |
| `security/every-endpoint`: keeps secrets as fingerprints | `segments.quote_send.link_key` is plain text and not listed | segments or security |
| `operator/plan-lists`: every endpoint, every page | 12 endpoints and 3 pages of segments, notices and brands are in no plan list | segments, insights, operator |
| `test/practice-evening` | 409 `id_check` | setup or ordering |
| `demo/demo`: leaves no job or event undone | 6 events left | not looked into |

No test was skipped or weakened for them.

## Not proven, and open

- The browser journeys of other modules were not run.
- The old stuck payment (point 1) cannot be reached through the screens any more; tests write it into the database.
- The emirate on a company bill is optional. E-invoicing needs it and says "data missing" without it.
- A guest paying such a bill by phone is told to ask staff. No browser test covers that sentence.
- Unsent note: nothing clears it if the device is wiped before sending; it shows the time, and goes with the order.
- Unsent note is not synced, so a screen reading the cloud's copy of a venue does not show it.
- The first run of one journey (pickup numbers, `ordering.spec`) failed once during point 4 and passed in every run
  since. The cause is not known.
- A separate `two-servers` test was not written for the unsent note, since it is deliberately not synced.

## Afterwards: four missing rows of the checklist

Asked for by the lead once the seven points were in.

| Row | What a user can do now | Tests |
| --- | --- | --- |
| 7.3.5 | Open a closed bill again with a manager's right or PIN and a reason. Credit note, correct it, pay the difference or get it back, new invoice | `payments/reopen.test.ts` (ends equal to a bill that was right the first time), `e2e/payments.spec.ts` |
| 7.1.15 | Owner sets suggestions per dish or category; one tap at the till; never an allergen of the guest | `catalog/upsells.test.ts`, `features/ordering/suggest.test.ts`, `e2e/payments.spec.ts` |
| 7.3.14 | Take foreign notes at the owner's rate, change in AED, counted by currency at shift close | `payments/foreign.test.ts`, `e2e/payments.spec.ts` |
| 7.3.15 | Log chargebacks with slip, receipt, order history and files; books follow the outcome | `payments/chargeback.test.ts`, `e2e/payments.spec.ts` |

**For the merge.** Migrations 1102, 2112, 2113, 2114, 2171 (and 2170 above). New permissions `payments.reopen` and
`payments.chargebacks`. `SalePayment` has optional `fresh` and `returnedFils`; the ledger books no money from a
replacement invoice. `OrderHistoryDetail` is now a named schema. The published `claude/stage-4` has not been merged
into this branch.

**Proof on the final code.**

```
pnpm fix, pnpm typecheck, pnpm build      clean
npx vitest run                            Tests 5 failed | 1982 passed (1987): the five listed above
npx playwright test e2e/{payments,ordering,identity,devices,tax,catalog,ledger}.spec.ts --trace off
                                          65 passed
```

`sync/recovery.test.ts` fails now and then in a full run. It does so without this work too: with the CPUs kept busy it
failed 3 of 6 times on `f1cf67a` with only the start fix, and 2 of 4 on this branch; alone it passed 4 of 4.

**Not proven, and open.**

- The browser specs not listed above were not run.
- Re-opening: refused for delivery app bills and after a refund; tables are not taken again.
- Foreign cash is not printed on the receipt; refunds of it go back in AED.
- Chargebacks are typed in by a person. Bad-debt VAT relief on a lost one is a question for a tax agent.
- Suggestions are on the till and order screen only, not on the guest's phone.
- No `two-servers` test was written for re-opening, suggestions, foreign cash or chargebacks.

## Merged with `claude/stage-4` (73bc8a60) and checked again

Everything below was run on `5596dcd8`.

```
pnpm typecheck, pnpm build        clean
npx vitest run                    Test Files 267 passed, Tests 2357 passed
npx playwright test --trace off   205 passed
docker build -f deploy/Dockerfile, bash deploy/test.sh mubinflow:test    All good
```

The five failures and the restore test reported above no longer fail. The published stage-4 is now merged.

Re-opening a closed bill was checked against what came since, which found three money faults, now fixed:
a minimum spend top-up charged on top of what was added to a re-opened bill; a walked-out bill could be re-opened
under its debt (now refused); and any partial refund of a bill paid from a deposit failed as an unknown gift card,
which was not only about re-opening.

## Audit 3: five till faults

Passed on by the audit session (`docs/build/reports/audit-3.md` on `claude/audit`). Numbers are the audit's.

| Fault | What changed | Proof |
| --- | --- | --- |
| 6. A table order makes no sound | An order that goes to the kitchen by itself, or is paid first, is put on the floor's list as "Table T1 ordered from a phone". The bell counts it, and rings again for a second round | `ordering.test.ts` (2), `guest-ordering.spec.ts` |
| 13. Bill lines do not add up | One rule, `billRows` in core: charges, then the VAT on them, then the total; what the prices already carry is named under it. Used on the till's bill window, pay screen, printed bill, guest bill and guest receipt. It also stops a discount being listed under prices that already had it | `bill-rows.test.ts` (4), `payments.spec.ts` "every bill adds up" EN and AR |
| 18. No new guest at the counter, cup name lost | "Add as a new guest" inside Find guest, with the typed number filled in. The cup name is kept with the basket | `segments.spec.ts` "first-time guest" EN and AR |
| 19. A free coffee is easy to miss | Stamp cards show under the guest's name at the counter. The reward sits right under the amount to pay. No "Points: 0" where the house gives no points | `payments.spec.ts` "earned" EN and AR, on a phone |
| 20. The change disappears | The pay screen keeps it with its place in the history, so Close brings it back | `payments.spec.ts` "closing a receipt" EN and AR |

Found on the way: tests under `packages/*/src` never ran (`vitest.config.ts` looked only in `test/`). They are included now; the five files there pass.

Not covered: a guest picked at the counter (not the cup name) is still forgotten on leaving the screen. Web orders and kiosk orders do not ring this bell; they have no table.

## Audit 3: the closing papers

| Fault | What changed | Proof |
| --- | --- | --- |
| 9. After midnight the money pages open on an empty day | Shifts, the day report and Payments open on the business day | `payments.spec.ts` "after midnight" EN and AR, at 03:30 |
| 10. A cash refund is not rounded to the coin | All the cash of one refund is rounded together. The odd fils are kept on the refund (`rounding_fils`, migration 2115) and booked as rounding, as on a sale | `closing.test.ts` |
| 11. Reports leave out the closing drop and the difference | Z, X, day report and the printed paper show what went to the safe at closing on its own line, the difference, and each reason. The drawer lines still add up to what should be in it | `closing.test.ts`, `payments.spec.ts` |
| 25. "Opening float" on the Arabic Z report | No English words are stored beside a float; old rows are blanked when read | `closing.test.ts`, `payments.spec.ts` |
| 26. A pass is "Gift card sold" | Called a prepaid pass in Payments, its Excel and the journal. The money is booked where it was. Journal entries already written keep their old wording | `closing.test.ts`, `payments.spec.ts` |

## Audit 4

| Fault | What changed | Proof |
| --- | --- | --- |
| A6. The day report looks short during an open shift | It says how much of what is expected sits in drawers not closed yet, on screen and on paper | `closing.test.ts`, `payments.spec.ts` "after midnight" EN and AR |
| audit 3, 9 (the rest) | The date fields of the ledger and venue-pack pages start on the business day | `trading-day.test.ts` |

Audit 3 faults 10, 11, 25 and 26 are in stage-5 through commit `b0728db3`; audit 4 was run before it was joined.

## Busy night at the till

| Request | What changed | Proof |
| --- | --- | --- |
| The number of a split payment is lost on reload | Kept in the browser with the bill until the payment is done, like the line keys | `payment-number.test.ts` |
| A price change reaches an open till | A basket begun before keeps the old price until the cashier has seen both and said so; sending and holding wait | `prices-told.test.ts`, `till-speed.spec.ts` two screens |
| Speed for a cashier | This hour's sellers first (a switch), search by number and first letters in both languages, repeat the last round, a sale by keyboard or scanner. Taps and seconds are in `docs/modules/ordering.md` | `dish-search.test.ts`, `till-speed.spec.ts` |
| A waiter's folded menu | Tables, Calls and Till stay above the scrolling list; Calls is a page with the number waiting | `waiter-menu.spec.ts` EN and AR, failed before |

Fault of my own, found by the full browser run and fixed: typing anywhere on the order screen went to the dish search, so a scanned scale label no longer added its dish (`devices.spec.ts`, both label tests).

"Bills" in the last request is the Till page, where bills wait for money. Seconds were measured by a script, so they show what the screens allow, not how fast a person is. No real scanner was used.

## Played days (claude/x-play)

| Play | What changed | Proof |
| --- | --- | --- |
| 300 | A new record already on its way is not asked for again; the counter is locked from the first press | `double-tap.spec.ts` at 0, 80 and 200 ms |
| (the other side) | A drink or round tapped twice is two; before, the bar poured one | `real-taps.spec.ts` |
| 314 | "Open shift" waits a moment where "Close shift" was just pressed | `double-tap.spec.ts` |
| 301, 316 | Offline: cash and "Send" are kept on the device, listed and sent later; every other change fails aloud | `offline-till.spec.ts` |
| 302 | "Bills to pay" lists only what is owed | `bills-to-pay.spec.ts` |
| 340, 323 | Closing lists unpaid bills; the drawer goes only to people who take money here | `bills-to-pay.spec.ts`, `closing.test.ts` |
| 319, 320, 321 | Prices on refund lines, one PIN, Back closes the PIN box | `refund-till.spec.ts` |

Not covered: opening a new table or counter sale while offline says there is no connection and keeps nothing. Unpaid bills at closing are a warning on the screen; the server does not refuse. No real touch screen or scanner was used.
