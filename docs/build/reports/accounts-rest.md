# Report: accounts (`tax`, `ledger`)

## 1. Branch and last commit

`claude/accounts-rest`, with `claude/stage-4` at `cf3a721` merged in. The last commit of the branch is the one that holds this report.

**Not all checks are green on this merged state.** See section 3.

## 2. What a user can now do

- Let a company pay later: credit limit held at the till (also by a venue server that is offline), one payment for several invoices, statement to print, reminders, age of debts, cheques that bounce.
- Keep equipment: buy, write off monthly, sell with a tax invoice and VAT in the return, or throw away. Keep loans with their instalments. Pay a licence for the year at once and have it spread.
- Close a month from one list of what is missing, see what arrived late, print the month for the accountant.
- Turn a received supplier e-invoice into a supplier bill.
- At the till: a company bill asks for the address before money is taken, known companies are filled in by name or tax number, and an account can pay what it owes into the shift.
- Export the audit file in the FAF layout. Print a pro-forma bill that says it is not a tax invoice.

## 3. Proof

Run on the merge of `cf3a721`. The commit after it only changes this report.

```
pnpm lint        exit 0
pnpm typecheck   exit 0
pnpm db:types    exit 0, no diff
npx vitest run   Test Files  2 failed | 190 passed (192)
                      Tests  2 failed | 1888 passed (1890)
pnpm build       exit 0
pnpm e2e --trace off               47 failed, 99 passed
pnpm e2e --trace off --shard=1/2   73 passed
pnpm e2e --trace off --shard=2/2   1 failed, 72 passed
```

What fails, none of it in `tax` or `ledger`. The files named are the same as on `claude/stage-4`; these checks were not run on that branch alone.

| Failure                                               | Cause                                                                                                                                                                                                                          | Suggested fix                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| e2e in one run: 429 on sign-up                        | The run signs up more than 100 companies in an hour, `identityApi.signUp` allows 100, and `perAddress` sets `allowList: []`, so the test server counts them too. In two halves, each with a fresh server, this does not happen | Yours to decide: a test-only exception, or CI in shards |
| e2e `operator.spec.ts:18`: "Guests" stays in the menu | `pages/console/nights` is in the `guests` menu group and `operator/features.ts` gives the path `nights` no feature                                                                                                             | Add `['nights', 'nightlife']` to `PAGE_PATHS`           |
| `every-endpoint.test.ts`, secrets                     | `purchasing.order_send.link_key` is not on the list                                                                                                                                                                            | Its owner says why it is stored so, or hashes it        |
| `sync/recovery.test.ts`, one test                     | Flaky. It failed in the full run and then passed 3 of 3 alone. It also failed 1 of 4 on an earlier `stage-4` alone                                                                                                             |                                                         |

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

- The three things in the table of section 3 need an owner before `main` can be green.
- Decide with a tax agent: the audit file layout, and whether e-invoice credit reasons A and C are enough.
