# Tax

**Does:** tax invoices, credit notes, charges per branch with a start date, bilingual A4 and 80 mm documents, invoice list, VAT return with drill-down and filing, fee statement per month, e-invoicing queue, audit file.

**Decisions**

- Cash rounding goes back with the credit note that leaves nothing that cost money: a free dish left on the bill does not keep it.
- Refunds are credit notes only. Two refunds at once queue on a named lock, and can never exceed the invoice.
- A wrong buyer is corrected by a credit note plus a new invoice that carries `replacesInvoiceId`. Stock must not be deducted again for it.
- A company without a TRN is not VAT registered: no VAT on its sales.
- A filed return is a snapshot. Documents that arrive later for filed dates go into the next return.
- Money going back to a guest is the payments module's work.

**With a server in the venue**

- The venue sells, refunds, reissues and prints for its own branch offline. VAT returns, audit file and e-invoicing pages are cloud only.
- The venue only queues e-invoices. The cloud sends them after they arrive.
- Documents that arrive for a filed period go into the next return. Both returns say so.
- Charge settings belong to the branch and are changed on its server. The cloud passes the request on, and refuses while the venue is offline.

**Open**

- E-invoicing has a test provider only. A real accredited provider implements `EInvoiceProvider`. Never tried against a real one.
- The audit file (FAF) layout and the VAT return boxes were checked against second-hand copies only, see below.
- Imports and reverse charge: said on the supplier bill. Box 6 (goods), 3 (services and reverse charge), 7 (credits on imports), 10 (claimed). Box 6 must still be compared with what customs reports. A business without a TRN declares nothing.
- VAT inside fees taken out of card and delivery payouts is claimed from the payout (box 9). Do not enter the same fee invoice again.
- The pro-forma bill belongs to ordering (`print/bill`). It carries no tax number and says it is not a tax invoice.

## Audit file and VAT return

`domain/audit-file.ts` writes the FAF: company, purchases by line, sales by line, general ledger, each with a totals row. The column names and order come from an open-source ERP app that cites Appendix 5 of the FTA document of October 2017. **No official page could be opened.** A tax agent must confirm it, and whether a newer layout replaced it.
Not filled: tax agency and agent (TAN, TAAN), permit numbers, foreign currency, customer country other than AE, purchase tax code IA. Expenses entered by hand have no supplier TRN.
VAT 201: boxes 1a-1g, 3-14 are filled. Box 2 (tourist refunds) is not filled, and the questions after box 14 that some call box 15 are not answered: neither is certain from a source we could open, so the VAT page says to ask a tax agent.

## E-invoices against PINT AE

`pnpm check:einvoice` (also in CI) writes ten documents with our code and runs them through the rules below; the rule and Saxon files are fetched from Maven Central by pinned checksum, so it needs Java and the first run needs the network.

Checked on 2 January 2027. Ten documents (plain, service charge with fee, fee outside VAT, cash rounding, transfer, credit note, goods, buyer without TRN, unregistered seller, zero rated) were written with `domain/ubl.ts` and run through the OpenPeppol schematron 1.0.5 rules (release 2026.11, both rule files, taken from Maven Central): no failures. A broken copy did fail, so the rules were running. The UBL XSD was **not** run, and the official example files could not be reached (docs.peppol.eu is blocked): no comparison with them.
The field list used for paths and cardinality is an unofficial transcription (PINT AE 1.0.4, Ministry field list 1.0). Version 1.1 of the Ministry's list is unchecked.

Gaps, term by term:

| Term                         | Gap                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| IBT-007 VAT point date       | Not sent when the supply day differs from the issue day (reissued invoices)                                         |
| IBT-186 exemption reason     | Not known to the system: a document with exempt lines is held as "incomplete"                                       |
| BTAE-02 transaction type     | Always 00000000: free zone, deemed supply, margin, summary, continuous, agent, e-commerce, export are not supported |
| BTAE-03 credit reason        | Only A (cancelled) or C (amount changed). Not asked from the person                                                 |
| IBT-008, 073, 074 periods    | No summary or periodic invoices                                                                                     |
| IBT-005 currency, BTAE-04    | AED only                                                                                                            |
| BTAE-15/18 registration type | Trade licence only, no passport or Emirates ID for a buyer                                                          |
| BTAE-09 reverse charge       | Not supported                                                                                                       |
| IBT-158 HS and service code  | One code for everything sold, not per dish                                                                          |
| IBT-147 price discount       | Always 0: discounts are already inside the price                                                                    |
| IBT-130 unit                 | C62 and GRM only                                                                                                    |
| Used equipment               | Its sale has a printed tax invoice but is not sent as an e-invoice                                                  |
| Self-billing                 | Not supported                                                                                                       |

## Limits, deadlines and open questions

- Cash purchases (MD 256/2026): limits per legal entity, warned on the pay, expense and asset screens (`tax/cash-limit`). The whole VAT of a breaching purchase is left out. Not counted: till paid-outs and "intended to be paid in cash".
- Daily `tax.deadlines`: VAT registration (companies without a TRN), VAT return (periods follow the last filed one, else the last calendar quarter) and e-invoices (14 business days, unconfirmed lunar holidays count as working days). `ledger.corporate_tax_due` assumes the calendar year.
- `tax.choices` asks: VAT on a bill paid wholly as staff meal, and a tax invoice for a booking deposit at receipt. Unanswered means as before. An advance invoice always equals what is left of its deposit (`payments.deposit_invoice`): it is credited whole and issued again at each use or refund, and only the payments module may credit it. A card chargeback of a deposit does not move it.
- Free goods are a hand-kept register (`tax.free_supply`). Nothing is posted to the VAT return.

## Several companies (7.17.5)

One company of the product may sell through several companies, each with a TRN. The first is the company itself (its id, its details); the others are `identity.legal_entity`. A branch belongs to one from a day on (`identity.branch_entity`), never a day in the past. `entityAt(ctx, branchId, day)` answers which.

- A supplier e-invoice is booked only at a branch of the company it is addressed to. An account's statement is per company: what that company charged, less what was placed against those charges.
- Every document keeps the company it was written under (`seller.entityId` on invoices, `legal_entity_id` elsewhere, null for the company itself), so a move changes nothing issued. A credit note and a reissue stay with the original's.
- Each company has its own number series in a branch. The cloud reserves it when the branch is moved, so a venue's own server never chooses one.
- The VAT return, filed periods and audit file are per company, or one for a tax group. VAT is never added over two TRNs otherwise.
- Stock sent between branches of two companies is noted in `tax.intercompany` at cost. It enters the returns only once the business answers that VAT is charged on it; `print/intercompany/:id` is the invoice.
- Each company has its own profit and loss, balance sheet, trial balance, cash flow and audit journal, and they balance on their own (`apps/api/test/group-month.test.ts`). What pays for both is shared between them: a supplier payment by the bills it pays, a card payout by the takings in it, wages by the branches the payroll booked them to, a repaid advance by where it was lent. Loans, manual entries and bank lines without a branch are the first company's. One company paying another's bill shows in the paying side of the billed company's books; what the two then owe each other is the accountant's to book.

Open: the ledger does not post the VAT or the debt of a transfer between companies (the accountant does); a transfer is valued at cost, not a transfer price; payroll and wage files, purchase orders, e-invoicing settings are still of the company as a whole.
