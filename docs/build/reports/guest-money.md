# Guests' money and access: report

## 1. Branch and last commit

`claude/guest-money`, started from `claude/stage-2` and merged with it again (29b48ad). The checks below ran on c63d0dd; the only commit after it adds this report. No pull request.

## 2. What a user can now do

- **Sell a gift card or paid credit at the till** (`/pos/gift-cards`): money in a shift, by cash, card or transfer, owed in the books until used. Give an unused one back. From the back office, gift cards and credit can only be given away, booked as a cost. What expires unused goes to other income. A test ties the sum of all cards and passes to the account (B3).
- **Sell a prepaid pass and use it on a bill** ("Prepaid pass" on the pay screen): what it covers is billed at what those uses cost when bought (B2).
- **A guest pays a booking's deposit** on their own booking page, or by the link staff copy from the booking. It comes onto the bill. A no-show or late cancellation keeps the fee they agreed to, with a tax invoice, and returns the rest. The host can excuse it, or cancel without a fee (B4).
- **See a blocked guest** on the order screen, the booking, the host stand and in an alert. The reason stays on the profile (B5).
- **Get back in**: a reset link, ten recovery codes that work at a venue without internet, a manager turning a lost second step off, and `node apps/api/src/cli.ts recover <email>` on the server for a sole owner. Every one ends other sessions and is logged (E6).
- **Pause a branch**: no new orders, items, guest orders or card sales. Open bills can still be paid. Till, guest page and branch form say so (E4).

## 3. Proof

```
pnpm lint        Checked 1001 files in 640ms. No fixes applied.
pnpm typecheck   tsc -p packages/core && ... && tsc -p .   (no errors printed)
pnpm db:types    Wrote apps/api/src/platform/db-types.ts   (git status clean afterwards)
npx vitest run   Test Files  92 passed (92)
                      Tests  848 passed (848)
pnpm build       ✓ built in 826ms
pnpm e2e         84 passed (5.2m)
bash deploy/test.sh mubinflow:test   ... ok: updated, and the data is still there / All good
pnpm audit --prod --audit-level high   2 vulnerabilities found, 1 low and 1 moderate (none high)
```

CI runs only on `main` and on pull requests, so these are its four jobs run in this session. GitHub has not run them on this branch.

A separate reviewer read the diff and found ten faults in the first version, among them ways to create money with a pass, to learn a sold card's code, to be asked for a deposit twice and to dodge a late fee. All are fixed in 3b22bdf. All have a test except two: the lock taken when a fee is kept, and the steady answer time of the reset request.

Screens looked at with demo data, English and Arabic: gift cards, till, gift cards and passes (office), my account, forgotten password. The deposit, blocked and paused screens were checked by browser tests, not looked at by eye.

## 4. Not done

- **No sender for emails exists.** Reset links are made, but nothing on a live server can send them; the page says so. Plug one into `setPasswordResetSender` (identity `index.ts`).
- **A fee larger than the deposit cannot be collected**: no card is held. Staff are told.
- Deposits paid in cash or by card are not returned by themselves: staff are told to hand them back.
- Gift cards cannot be bought online, and a card sale prints no receipt.
- VAT on the deposit when it is received is not booked (it is charged on the final invoice), and no VAT is charged on expired cards. Research marks both uncertain (`01-uae-tax-fees-invoicing.md`, lines 70 and 388).
- Online payment was tried only with the built-in practice gateway, never with Ziina or Stripe.
- A pass given free no longer exists: the back office cannot issue one, because a bill it covered could not be closed.
- Loyalty rewards have the same weakness the review found in passes (a reward can be applied while a terminal is taking the bill). It was there before and is not changed.

## 5. Changes outside my modules, and new exports

- **Ledger** (also worked on by `claude/accounts-rest`): handler `ledger.stored_value` on `guests.credit_changed` (`creditChangeDraft`, `onCreditChange`); account `given_away` (6410); passes are booked in account 2310 with the gift cards; method `pass` maps to it; texts `memo.credit_given`, `memo.credit_written_off`.
- **Contracts**: optional `given` and `opening` on `guests.credit_changed` (`opening` is the same field `claude/setup` adds); payment method `pass`; guest visit can be blocked as `branch_paused`.
- **Platform**: `session.ts` ends sessions by `app_user.session_epoch`.
- **Ordering**: `discountFils` on the lines of `checkForPayment`; the blocked flag of an order is shown to everybody who sees it; selling is refused in a paused branch.
- **Tax**: used only, through `issueInvoice` and `feeProfile`.
- **Web shared**: the alert bell shows parameters ending in `Fils` as money; banner for a paused branch on till screens.
- **Migrations**: `0030_identity_recovery.sql`, `1552_reservations_deposit_terms.sql`.
- New exports: identity `assertSelling(ctx)`, `recoverFromServer(services, email)`, `setPasswordResetSender(services, sender)`; guests `blockedGuests(ctx, ids)`, `cancelValue`, `codeForSale`, `issue(ctx, input, { origin, code })`; payments `payBookingDeposit`, `settleBookingMoney`, `bookingMoney`, `checkBookingPayments`, `takesOnline`.

## 6. For the lead

1. **Merging with `claude/setup`**: both touch `guests/application/value.ts` (`issue`) and the ledger handlers for `guests.credit_changed`. Keep both handlers: mine skips `opening`. Its import books gift cards brought over; `claude/setup` must not use the back office endpoint for paid cards.
2. Choose an email provider.
3. Ask the tax agent about VAT on deposits, on kept fees (on by default, can be switched off) and on expired cards.
4. Merging with `claude/accounts-rest`: `payments/application/pay.ts` and the ledger chart and index changed on both.

## 7. Joined with stage 4

Merged `claude/stage-4` up to 6e30087f. Run on the merged code: lint and typecheck clean, `db:types` without a diff, `npx vitest run` 205 files and 2001 tests passed, `pnpm build`, `pnpm e2e --trace off` 163 passed. The install script (`deploy/test.sh`) and CI were not run again on it.

- Recovery counts tries with `attempt`/`forgive` on the side connections, as sign-in does. Recovery codes need a password session, not a PIN one.
- A manager can turn the second step off only for somebody with no more rights than their own.
- Support sessions are read-only, so they can reset nothing. The list of addresses closed to support was matched against the address with its id in it, so it could not close one with an id; it now uses the route. A guest's booking link is on it.
- Setup's imported gift cards keep their opening-balance booking; account 2310 keeps its old name.
- Card sales open the drawer on the server. A practice bill cannot use a pass. `node deploy\box\cli.ts unlock` is the Windows way for a locked-out owner.
- One fix outside my modules: guest pages of plan features crashed (`app/routes.tsx` asked a signed-in session for them).
- `e2e/ordering.spec.ts` "stations and reasons ... pickup screen" failed in some runs, also on plain stage 4, and passed in the last.

## 8. The lead's follow-ups

Done, each with its tests:

- **Password reset by email** goes through the company's email account (`platform/mail`). On a live system without one, no link is offered.
- **Gift cards bought online** for a friend: `/gift-card/<branch>`, switched on per branch under Money, Till and online payment. Needs online payment and text messages. The card is made when the gateway confirms the money; the code goes by message and shows to the buyer for a day. AED 50 to 2,000.
- **Printed receipt** for a card, pass or credit sale. The code is on paper only for the seller, within ten minutes; the print job keeps it sealed.
- **Loyalty reward** is refused while a terminal or payment page is taking the bill.
- **Checklist**: rows 7.11.4, 7.12.7, 7.12.8, 7.12.11, 7.12.13, 7.24.5 and the guest-money lines of the gaps and screens tables.

Changes outside my modules: inbox (text kind `gift_card`, sealed code, registers the sender with payments), devices (a sealed code in a print job, filled in only for the printer), migration `2130_payments_gift_online.sql` in the payments range.

Not done: nothing tried against a real payment company, text message provider, email provider or printer. A gift card cannot be topped up online. A message that fails to send is seen in the inbox; the buyer's page has the code for a day.

Proof on the merged code is in section 9.


## 9. Proof after the follow-ups

- On the merge with `claude/stage-4` (3f9313fd): `pnpm lint` and `pnpm typecheck` clean, `npx vitest run` 265 files and 2336 tests passed, `pnpm build`, `pnpm e2e --trace off` 200 passed.
- `bash deploy/test.sh mubinflow:test` ended "All good", on the image built from 13ddac95, before the last merge of stage 4.
- The new pages were looked at in both languages (gift card page and its status), and the till settings card in English.
- CI has not run: it runs only on `main` and pull requests.

## 10. Audit faults after stage 5

Each with a test that failed first.

| Fault | What happens now |
| --- | --- |
| Audit 2, day 4 #4: "Refund" in Money, Invoices gave no money back | The money is recorded as owed and listed on Money, Payments with "Give back". The till does not offer it twice |
| Audit 2, day 3 #6: a refund took a stamp card below zero | A refund takes back at most what is still held; the rest is forgiven as its own entry |
| Audit 3 #17: a code was shown once, with no copy, share or print | All three; a lost code is found by the buyer's phone and shown with a manager's approval |
| Audit 3 #28: a drawer open past closing, neither day report added up | The drawer is told by the day's shifts; open drawers and cash counted with another day are named |
| Audit 3 #35: "Open shift" offered a drawer somebody else had open | It offers a free one |

- Migrations `2131_payments_owed_refunds.sql`, `2132_payments_value_buyer.sql`.
- New permission `payments.find_code` (managers).
- Outside my modules: `'supplier'` added to `PAGE_PATHS` (the plan-lists test failed on stage 5); the invoice panel in `features/tax` calls payments.
- `taxApi.createCreditNote` on its own still records nothing as owed. No screen calls it any more.
- An owed refund cannot be withdrawn, as a credit note cannot.
- A code sold before this change is found only through its guest or its online payment.

Proof on 91366597 (`claude/stage-5` up to 6529f4ef merged in): `db:types` without a diff, `pnpm lint` and `pnpm typecheck` clean, `npx vitest run` 334 files and 2663 tests passed, `pnpm build`, `pnpm e2e --trace off` 268 passed. `deploy/test.sh` and CI were not run on it. The new back office list and the code screens were looked at (both languages for the list, English for the codes); the day report warnings were not looked at.

## 11. One proof that the money agrees (lead's task)

`apps/api/test/money-days.test.ts` plays 10 fixed random days, one business with two companies and one day on a venue server with the line to the cloud cut twice, in under a minute together. `MF_MONEY_ACTIONS=14` makes each day longer. `MF_MONEY_SEEDS=100:149` plays other days (at most about 60 in one run: each signs up a company, and sign-up is limited). A failure prints its seed and what happened.

A day has counter, table and phone orders, splits, voids, discounts and comps, service charge and fee, tips, cash rounding, deposits, gift cards, store credit, passes, house accounts, refunds (cash rounded to the coin) the same and the next day, tips keyed in from card slips, back office credit notes, a walk-out, drawer pay-ins and drops, and bills after midnight. At the end these agree to the fils with each other and with what the test itself took and gave back: both drawers, both day reports, every invoice with its payments, credit notes, the VAT return, the ledger (balanced; sales, service, fees, VAT, tips, card and online money, deposits, cards, credit, customers' debts, money still to give back), the sales and payment-method reports, and every card's balance.

Faults it found, each now with a small test of its own:

1. A till refund could take money already owed by a back office credit note on a bill paid two ways; the owed amount could then never be handed over (`owed-refunds.test`, migration `2133`).
2. A back office credit on a walked-out bill took the money off what customers owe while the walk-out debt stayed, to be collected again. It is now refused, as opening such a bill again is (`nightlife.test`).

Both were in the back office refund added in section 10.

A walked-out bill can now be corrected: the credit note and the debt move together (`nightlife.test`, and the random days credit walk-outs too). Open: a debt already collected or written off cannot be corrected.

Not covered: delivery app orders, hotel room charges, catering invoices, foreign cash, chargebacks, loyalty rewards, and re-opened bills are not played. Guests paying from their phones are not played on the two-server day.

Proof. On f3d9bc2d: lint and typecheck clean, `npx vitest run` 378 files and 2840 tests passed, `pnpm build`, `pnpm e2e` 303 passed and 4 failed, all four on a text missing from `claude/stage-5` at that time (`notices:area.channels`), since added there.

The lead then took this work into `claude/stage-5`. On its head aa0b6f43: the money days, payments, nightlife, plan lists and endpoint security tests pass; 8 tests of `words.test.ts` fail on Arabic wording in texts of other packages; of the identity, insights, payments and tax browser files 74 passed and 2 failed ("the waiter signs in on a connected till": no "Tables" link; "counted dishes show what is left" in Arabic: the message is not found), neither in code I changed tonight. The whole suite was not run through on that head, and neither were `deploy/test.sh` or CI.

## 12. Audit 4 M1, and the wider random days

- **M1** fixed: a card or online tip given back to the guest comes out of the staff's pool (`people.test`). A tip given back in a later month than it was paid out comes out of that month's pool; where that pool is smaller, the business bears the rest.
- The days now also play: deliveries with their bills, price credits, supplier payments, the stock's worth after the night job, coupons, subscriptions, a waiter's hours and a payroll that pays the tips and wages; and two companies in one group (books and VAT return of each, and that they add up). They are checked against the supplier balances, input VAT and box 9, the stock account, tips through payroll and wages.
- Found and fixed, outside my modules (`ledger`): a supplier's price credit on a bill already paid was listed nowhere and never set against the next bill, so the supplier could be paid twice over while the books showed less owed (`ledger/supplier-credit.test`). It is now taken off that supplier's open bills, due first first. A credit larger than everything open still shows only in the books until the next bill.
- Still not played: automatic offers (only a coupon), subscription renewals, returns of goods to a supplier, delivery apps, hotel, catering, foreign cash, chargebacks, loyalty, re-opened bills. Payroll is not played on the venue server (it is cloud work).

## Later: more of the money in the random days

The days now also play payment links (whole and part of a bill), Tabby and Tamara from the code on the bill, food paid ahead of a booking (eaten, added to, or cancelled by the venue and paid back) with a minimum spend charged or let go, corrections of walked-out bills, and after each day the closing of the year: January's profit and loss stays and the new year starts at nothing. Over seeds 11 to 60 every move happened and every day agreed. No fault in the product was found by these additions.
