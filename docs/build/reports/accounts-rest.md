# Report: accounts (`tax`, `ledger`)

## 1. Branch and last commit

`claude/accounts-rest`, with `claude/stage-2` at `29b48ad` merged in. The last commit of the branch is the one that holds this report.

## 2. What a user can now do

- Let a company pay later: credit limit held at the till (also by a venue server that is offline), one payment for several invoices, statement to print, reminders, age of debts, cheques that bounce.
- Keep equipment: buy, write off monthly, sell with a tax invoice and VAT in the return, or throw away. Keep loans with their instalments. Pay a licence for the year at once and have it spread.
- Close a month from one list of what is missing, see what arrived late, print the month for the accountant.
- Turn a received supplier e-invoice into a supplier bill.
- At the till: a company bill asks for the address before money is taken, known companies are filled in by name or tax number, and an account can pay what it owes into the shift.
- Export the audit file in the FAF layout. Print a pro-forma bill that says it is not a tax invoice.

## 3. Proof

Run on `a36e085`, the last commit that changes code. The commit after it only changes this report.

```
pnpm lint        Checked 1016 files in 773ms. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    exit 0, no diff
npx vitest run   Test Files  95 passed (95)
                      Tests  836 passed (836)
pnpm build       ✓ built in 990ms
pnpm e2e --trace off   81 passed (5.4m)
```

Screens were looked at with demo data in English and Arabic, desktop and phone: customer accounts, account panel, statement, month end, month report, bank, equipment, loans, repeating costs.

E-invoices: ten documents passed the OpenPeppol PINT AE 1.0.5 schematron rules, and a broken one failed. This was run by hand from a scratch folder, not in CI (`docs/modules/tax.md`).

## Added after the first report, asked for by the lead

- **D2** (company address at the till): fixed. Money was never lost: cash rolled back, and a card was charged and held "in doubt" until the address was given. Now it is refused before the card is charged. A bill that grows past AED 10,000 while the card is at the terminal still ends in doubt, and can be applied after the address is added.
- **D3** (Arabic option names): invoices already carried them; only the print did not show them. Browser test failed without the fix and passes with it.
- **Payout before its payments**: `payments.settled` has an optional `method`. Chosen over waiting, so handlers need no order and no retries.
- **Account money at the till**: `/pos/accounts`, `POST /payments/house-accounts/:id/collect`.

## 4. Not done

| Item | Why |
|---|---|
| E-invoice against the official data dictionary and examples | docs.peppol.eu, mof.gov.ae and tax.gov.ae are blocked. Checked against the published rule files and an unofficial copy of the field list. The gaps, term by term, are in `docs/modules/tax.md`. The UBL XSD was not run |
| Audit file and VAT return against the published layout | No official page could be opened. Built from a second-hand copy of the 2017 layout. A tax agent must confirm |
| Real e-invoice provider | Never tried against a real service: none is chosen |
| Reverse charge and imports (VAT boxes 3, 6, 7, 10, 15, tourist refunds) | Not recorded anywhere yet |
| Receipt or undo for account money at the till | Not built. A wrong collection is entered again as an older invoice and paid out of the drawer |
| Reminders sent by the system | A person sends them by WhatsApp, mail or copied text, and it is noted |
| `demo.test.ts` under a minute | It took 76 to 78 seconds on this machine both without and with my demo additions |

A try by a research helper to attach an outside GitHub repository with PINT AE examples (`vshapenko/pint-ae-dotnet`) was refused by the session's permission mode. It was not retried. Nothing from it was read beyond file names.

## 5. Changes outside my modules

- `payments/application/pay.ts`: a bill on a house account calls `chargeHouseAccount` before the money is written. `TakePayment.accountId` now also names the house account.
- `pages/pos/pay/page.tsx`: choose the account instead of typing its name, once accounts exist.
- `purchasing`: `billDraft(ctx, einvoiceId)` and `GET /purchasing/bill-drafts/:id`; `BillInput.einvoiceId`; the bills page opens a draft; `purchasing.bill_posted.supplierTrn` (optional).
- `ordering`: `pages/print/bill` has no tax number and says in both languages it is a pro-forma.
- `contracts`: `Buyer.tradeLicenceNo` and `licenceAuthority` (optional); events `ledger.asset_sold`; permission `ledger.receivables`; `RecurringInput.asset` is gone (equipment has its own records), `paidNow` added.
- `apps/api/src/demo/office.ts`, `GLOSSARY.md` (House Account), locales of `payments`, `ordering`, `purchasing`.

Exported for others:

- `ledger`: `chargeHouseAccount(ctx, { accountId?, paymentId, amountFils, number, date })`, `auditJournal(ctx, { from, to })`.

Migrations: `1404`, `1405` (tax), `1454`, `1455`, `1456` (ledger). No new dependencies.

Added with the lead's faults: `ordering` `CheckForPayment.buyerNeedsAddress` and the company form in `bill-dialog.tsx`; `GET /tax/buyers`; `payments.collectAccount`; `pages/pos/accounts` and its button on `pages/pos/till`; `ledger` exports `collectFromAccount(ctx, {accountId, paymentId, amountFils, date})` and `houseAccountCompanies(ctx, search)`; migration `1456`.

## 6. For the lead

- **`claude/guest-money`** changes `pos/till/page.tsx`, `pos/pay/page.tsx`, the locales of `ledger`, `payments`, `tax`, `ordering` and `contracts/tax`. Expect conflicts there. It books gift card money, so I did not touch audit item B3.
- **`claude/setup`** adds a subscriber of `guests.credit_changed` in `ledger/index.ts` and a posting rule beside mine. Keep both.
- Decide with a tax agent: the audit file layout, and whether e-invoice credit reasons A and C are enough.
