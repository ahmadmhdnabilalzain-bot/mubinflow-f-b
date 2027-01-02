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

A separate reviewer read the diff and found ten faults in the first version, among them ways to create money with a pass, to learn a sold card's code, to be asked for a deposit twice and to dodge a late fee. All are fixed in 3b22bdf. Most have a test; the lock when a fee is kept (finding 7), reset links and answer timing have less: the lock and the timing are not tested.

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

- **Ledger** (also worked on by `claude/accounts-rest`): handler `ledger.stored_value` on `guests.credit_changed` (`creditChangeDraft`, `onCreditChange`); account `given_away` (6410); account 2310 now "Gift cards and passes not yet used"; method `pass` maps to it; texts `memo.credit_given`, `memo.credit_written_off`.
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
