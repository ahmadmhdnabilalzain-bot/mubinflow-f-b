# Tax

**Does:** tax invoices, credit notes, charges per branch with a start date, bilingual A4 and 80 mm documents, invoice list, VAT return with drill-down and filing, fee statement per month, e-invoicing queue, audit file.

**Decisions**
- Refunds are credit notes only. Two refunds at once queue on a named lock, and can never exceed the invoice.
- A wrong buyer is corrected by a credit note plus a new invoice that carries `replacesInvoiceId`. Stock must not be deducted again for it.
- A company without a TRN is not VAT registered: no VAT on its sales.
- A filed return is a snapshot. Documents that arrive later for filed dates go into the next return.
- Money going back to a guest is the payments module's work.

**Open**
- E-invoicing has a test provider only. A real accredited provider implements `EInvoiceProvider`.
- The audit file follows the description in the research, not a verified official FTA layout.
- Imports and reverse charge (boxes 3, 6, 7, 10) are not recorded.
- Working-day deadlines skip weekends, not public holidays.
- No pro-forma bill: it is not a tax document and belongs to ordering.
