# Report: accounts (`tax`, `ledger`)

## 1. Branch and last commit

`claude/accounts-rest`, level with `claude/stage-5` as merged in `c43eb192`. The commit after it changes only this report.

## 2. What a user can now do

- Let a company pay later: credit limit held at the till (also by a venue server that is offline), one payment for several invoices, statement to print, reminders, age of debts, cheques that bounce.
- Keep equipment: buy, write off monthly, sell with a tax invoice and VAT in the return, or throw away. Keep loans with their instalments. Pay a licence for the year at once and have it spread.
- Close a month from one list of what is missing, see what arrived late, print the month for the accountant.
- Turn a received supplier e-invoice into a supplier bill.
- At the till: a company bill asks for the address before money is taken, known companies are filled in by name or tax number, and an account can pay what it owes into the shift.
- Export the audit file in the FAF layout. Print a pro-forma bill that says it is not a tax invoice.

## 3. Proof

Run on `c43eb192`, 2 January 2027:

```
pnpm lint              exit 0
pnpm typecheck         exit 0
pnpm db:types          exit 0, no diff (run again by itself: in the chain PostgreSQL was not yet up)
npx vitest run         Test Files  498 passed (498)
                            Tests  3767 passed | 1 skipped (3768)
pnpm build             exit 0
pnpm e2e --trace off   441 passed (24.8m)
```

Screens looked at with demo data: customer accounts, account panel, statement, month end, month report, bank, equipment, loans, repeating costs (before `stage-4`), and the supplier bill form with the new VAT choice, English and Arabic, desktop and phone (after it).

E-invoices: ten documents passed the OpenPeppol PINT AE 1.0.5 schematron rules, and a broken one failed. This was run by hand from a scratch folder before `stage-4`, not in CI (`docs/modules/tax.md`).

## Added after the first report, asked for by the lead

- **D2** (company address at the till): fixed. Money was never lost: cash rolled back, and a card was charged and held "in doubt" until the address was given. Now it is refused before the card is charged. A bill that grows past AED 10,000 while the card is at the terminal still ends in doubt, and can be applied after the address is added.
- **D3** (Arabic option names): invoices already carried them; only the print did not show them. Browser test failed without the fix and passes with it.
- **Payout before its payments**: `payments.settled` has an optional `method`. Chosen over waiting, so handlers need no order and no retries.
- **Account money at the till**: `/pos/accounts`, `POST /payments/house-accounts/:id/collect`.

## Added with the merge of `stage-4`

- **One kind of equipment**: a supplier bill line with `writeOffMonths` now makes one of the equipment records. A supplier credit reduces it, and events that come twice book nothing twice (`ledger/bill-assets.test.ts`; `equipment-to-books.test.ts` passes).
- **Reverse charge and imports**: a bill says it is an import of goods or a service from abroad. The VAT return fills boxes 3, 6, 7 and 10; the ledger books the VAT both ways.
- **VAT on delivery app commission**: picked up from `payments.settled` into the input VAT of the return.
- **`docs/CHECKLIST.md`**: rows of 7.18 and the related ones, with the counts.

## Added from the second audit

- The invoice names the emirate ("Dubai / دبي"), on screen and on the receipt printer.
- A credit note says "Difference", no longer "Difference refunded": the note does not know whether money moved.
- What the hotel owes: its account is chosen on the room charges page; the statement has a month to pick, and the payment is recorded on the account.
- Option names in Arabic on the invoice were fixed before the audit's commit was made current; `e2e/tax.spec.ts` checks it.

## Added on stage-5

- Rebates a supplier gives are booked: off the cost of sales, off what is owed or into the bank, with the VAT given back.
- Audit 3: the unit price on paper holds size and extras; a new expense gets the open business day; the invoices Excel shows service charge, fee and rounding.
- Several companies: statements are per company, and an e-invoice is booked only under the company it is for.
- Room charges made before the hotel's account was chosen are shown and can be put on it.
- The VAT page says that box 2 and the questions after box 14 ("box 15") are for a tax agent. The official guide could not be opened.

- Audit 3, round two: the VAT page's note was already corrected (31); a filed return's payment or refund is recorded on it (32); goods taken in with a late bill are booked on the bill's date (33).

- Open with several companies: a payment on an account is placed on the oldest invoices whichever company made them, and the entry for a second company's VAT payment is booked in the first company's books.

## Added for the lead's extras and audit 4

- Audit 4: the VAT page opens on the company's own period (M2); printed screens say whose they are, the VAT return and month report also their period (A3); "Sales" in the budget is named with its service charge and e-invoicing says its figure is before VAT and charges (A5); a cost paid from the bank is no cheque (M3).
- E23: cash for the weeks ahead names the cheques the money will not cover. E27: a report for a bank from Month end. E35: a weekly VAT check on the VAT page.
- E-invoicing dates: the official sites could not be opened; search summaries of official pages agree with `packages/uae-rules`.
- Not explained: audit 4 saw the e-invoicing 12-month figure 17.05 below net sales. By reading the code the two add the same documents; I did not reproduce it.

- Audit 5, fault 6: a new financial year starts at nothing; years are closed, reopened and filed on Accounts, Close the books.

## 4. Not done

| Item                                                        | Why                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-invoice against the official data dictionary and examples | docs.peppol.eu, mof.gov.ae and tax.gov.ae are blocked. Checked against the published rule files and an unofficial copy of the field list. The gaps, term by term, are in `docs/modules/tax.md`. The UBL XSD was not run |
| Audit file and VAT return against the published layout      | No official page could be opened. Built from a second-hand copy of the 2017 layout. A tax agent must confirm                                                                                                            |
| Real e-invoice provider                                     | Never tried against a real service: none is chosen                                                                                                                                                                      |
| VAT box 15 and tourist refunds (box 2)                      | Not recorded anywhere yet                                                                                                                                                                                               |
| Receipt or undo for account money at the till               | Not built. A wrong collection is entered again as an older invoice and paid out of the drawer                                                                                                                           |
| Reminders sent by the system                                | A person sends them by WhatsApp, mail or copied text, and it is noted                                                                                                                                                   |
| `demo.test.ts` under a minute                               | It took 76 to 78 seconds on this machine both without and with my demo additions                                                                                                                                        |

A try by a research helper to attach an outside GitHub repository with PINT AE examples (`vshapenko/pint-ae-dotnet`) was refused by the session's permission mode. It was not retried. Nothing from it was read beyond file names.

## 5. Changes outside my modules

- `segments`: the hotel setting has an optional account; `POST /segments/hotel/settings` takes either field alone.
- `devices`: the receipt's words now include `common`.

- `payments/application/pay.ts`: a bill on a house account calls `chargeHouseAccount` before the money is written. `TakePayment.accountId` now also names the house account.
- `pages/pos/pay/page.tsx`: choose the account instead of typing its name, once accounts exist.
- `purchasing`: the e-invoice draft use case and `GET /purchasing/einvoice-drafts/:id` (renamed: `stage-4` has its own bill drafts); `BillInput.einvoiceId`; `BillInput.reverseCharge` and `purchasing.bill_posted.reverseCharge` (optional); the bills page opens a draft; `purchasing.bill_posted.supplierTrn` (optional).
- `ordering`: `pages/print/bill` has no tax number and says in both languages it is a pro-forma.
- `contracts`: `Buyer.tradeLicenceNo` and `licenceAuthority` (optional); events `ledger.asset_sold`; permission `ledger.receivables`; `RecurringInput.asset` is gone (equipment has its own records), `paidNow` added.
- `packages/core/src/reverse-charge.ts` (new). `ledger.asset` status gains `returned`; `tax.purchase` source gains `settlement`.
- `apps/api/src/demo/office.ts`, `GLOSSARY.md` (House Account), locales of `payments`, `ordering`, `purchasing`.

Exported for others:

- `ledger`: `chargeHouseAccount(ctx, { accountId?, paymentId, amountFils, number, date })`, `auditJournal(ctx, { from, to })`.

Migrations: `1354` (purchasing, not my range otherwise), `1404`, `1405`, `1406` (tax), `1454`, `1455`, `1456`, `1457`, `1458` (ledger). No new dependencies.

Added with the lead's faults: `ordering` `CheckForPayment.buyerNeedsAddress` and the company form in `bill-dialog.tsx`; `GET /tax/buyers`; `payments.collectAccount`; `pages/pos/accounts` and its button on `pages/pos/till`; `ledger` exports `collectFromAccount(ctx, {accountId, paymentId, amountFils, date})` and `houseAccountCompanies(ctx, search)`; migration `1456`.

## 6. For the lead

- `operator/features.ts`: five of my pages were in neither list on `stage-4`, so `plan-lists.test.ts` failed on the merge. They are under `accounting` here. Take this file from my branch.
- Decide with a tax agent: the audit file layout, and whether e-invoice credit reasons A and C are enough.

## Added after that

- A closed financial year keeps the figures it was closed or filed with; what was written into it later is listed with who and when.
- Bank: what is in the books and on no statement line is listed; a matched entry is reversed only on confirmation, which frees the line; the payout of the company a statement line names is suggested first. There is no live bank feed: it needs a licensed open-finance account.
- Month end asks what was used and not billed yet, books it once per branch, and can take it back. "Close the books" asks the same.
- E22: tonight's profit on the owner's home, taken apart, with break even and one idea.
- A role for an accountant from outside: reads, downloads, asks about entries, changes nothing.
