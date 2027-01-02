# Ledger

**Does:** double entry posted from events, chart of accounts, closed periods and a guided month end, profit today, week and month, statements per branch, expenses, repeating costs, equipment, loans, supplier payments and cheques, customers who pay later, bank matching, 13 week cash flow, budget, corporate tax paper, export for outside accountants.

**Decisions**

- The financial year ends in the month the company names. Reports split there: income and costs count from the year's first day, and earlier years' result stands on 3100. No closing entries are stored: the year page shows the closing entry worked out from the books, so a late or late-synced entry corrects the carried figure by itself and exports hold nothing twice.
- Closing a year locks the books to its last day. It can be opened again until it is marked filed. Someone with `ledger.adjust_closed` can post a correction into a closed, unfiled year.
- The database refuses unbalanced or changed entries. Corrections are reversing entries.
- Each source is posted once: unique on company, source type and source key. An invoice payment and `payments.captured` share the key.
- A late event for a closed day is booked on the first open day. A person is refused.
- Posting rules are pure functions in `domain/posting.ts`. `posting.test.ts` is the table an accountant reviews.
- Goods are booked when they arrive, at the agreed price. Their bill clears exactly that amount; what it asks more or less changes the value of the stock. So "Goods received, bill not yet in" only ever holds goods that wait for a bill. Supplier credits lower the value of the stock too.
- Food cost is taken at the price the owner chose (last bill, average), goods come in at what was paid. Every morning at 05:30 the cloud sets the books to what the shelves are worth (`stock-worth.ts`), so the gap lands in the food cost of the day before and not in the accounts of some later year.
- Equipment is written off monthly in even shares down to what it is expected to be worth. Month bought counts in full. Selling books the gain or loss and VAT, with a printed tax invoice; the VAT return hears of it by `ledger.asset_sold`.
- A change of the tax number mid-agreement: months still to come share what the cheques really leave, so nothing stays "paid in advance".
- Loans: interest is a twelfth of the yearly rate on what is owed. What the bank really charged can be typed over it.

## Bank statement

- Statements are imported as files. There is no live feed from the bank: that needs an account with a licensed open-finance provider, which this product does not have.
- Card and delivery-app payouts are recorded in their own modules (`payments`, `channels`); the books post them to the bank, and the statement line is matched to that entry. Where the line names the company that paid, its payout is suggested first. Incoming money that fits nothing, while payouts are still on the way, points to the two payout pages.
- One statement line matches one entry. A deposit that covers two separately recorded payouts cannot be matched to both.
- A matched expense is cancelled only on confirmation, which opens the match.

## Month end and reversals

- The month is not ready until someone has said what was used and not billed yet (`accruals.ts`): booked on the month's last day against account 2030 and reversed on the next 1st, without VAT. A branch answers a month once; a second sending returns the first. "Take them back" undoes a month's accruals in full and asks again. The "Close the books" tab asks the same of the month its range ends in; the endpoint itself does not require it.
- Every reversal goes through `reverse()`: an entry matched to the bank statement needs confirming and frees the line. Reversed entries and their reversals are offered to no statement line. Reversing an expense's entry cancels the expense.

## Company guests

- A customer account can name who may sign, each with a limit for a calendar month. Named people make the signer compulsory at the till. The month report lists the tax invoices already given; no second invoice is made, so VAT is not counted twice.
- A venue's own server counts a person's month from its own venue's bills.

## An accountant from outside

- Role "Accountant from outside": sees the books and tax reports, downloads the journal and the audit file, asks about a journal entry (`ledger.ask`) and changes nothing else. The owner answers under Accounts, Questions.
- One login for several venues: each venue adds the same email; with the same password the sign-in asks which venue. Switching venue means signing out.
- Not open to this role: the bank page, expenses and supplier bills (their pages need rights that also write).

## Customers who pay later

- `ledger.house_account` and its charges, receipts and allocations. Payments calls `chargeHouseAccount` in the transaction that takes the money, under a lock, so the limit holds with two tills.
- The account goes to every venue. The cloud keeps `owed_fils` and, per branch, what of that branch's charges it has counted. A venue offline adds its own newer charges. It does not see what other branches charged meanwhile.
- A refund is taken off its invoice; what is left over pays the oldest unpaid one, else the account is in credit.
- Reminders are sent by the person (WhatsApp, mail or copied text) and noted. Nothing is sent by the system.
- At the till (`/pos/accounts`) an account pays what it owes: payments books the money into the shift, the ledger writes a charge below nothing with the branch, which pays the oldest invoices. It works at an offline venue.
- A payout names its method (`payments.settled.method`), so it clears the right account even before its payments are booked. Chosen over waiting for the payments: no retries and no order between handlers.
- A company cheque is recorded under the account. "Record a cheque received" on the cheques tab is for cheques without an account.

**With a server in the venue**

- The books are kept in the cloud. The venue records its own branch's expenses and posts its own events. Everything else is cloud only.
- A journal line has `for_branch_id`, not `branch_id`: it goes where its entry goes, so salaries never reach a venue.
- Standard accounts have the same ids on every server (`platform.stable_id`).
- Reversals have stable ids, so an expense cancelled on both sides is undone once.
- A late sale for closed days is booked on its own date when the venue did not know of the closing.

**Open**

- Loans have a fixed rate. A changed rate: repay and enter it again.
- A bounced supplier or account cheque has no bank fee field; record it as an expense.
- A receipt in advance, more than is owed, is refused.
- A wrong collection at the till cannot be undone there. Enter the amount again as an older invoice and take the cash out of the drawer as paid out.
- The till prints no receipt for an account payment.

## Payroll, VAT and closing

- Wages: tips passed on clear what is owed to staff and are not a cost. Advances paid back clear `staff_advances`, the employee's pension share is owed to the pension fund with the employer's, and other deductions (fines, damage, meals, uniforms) lower the cost of salaries. The gratuity figure is the change of the provision and is negative when a leaver was paid out.
- Without a TRN no VAT is claimed: `application/vat.ts` is the one place, and every booking of money going out asks it.
- Writing an entry and closing a period share a lock, so nothing lands in closed days while they are being closed.
- The photo of a bill is protected: only people who may record expenses can open it.

## Partners

`/money/partners` and `/money/my-share` (E86). A share has a start month and is only added (`ledger.partner_share`), so a past month keeps its share; a closed month cannot get a new one. A month's profit is the books' result for the whole company (`balances`), split by largest remainder so the parts add up to the fils. Payments are journal entries: paid out to `owner_drawings`, put in to `owner_capital`, once; taking one back, or reversing its entry in the journal, reverses it. Drawings written outside (manual entries, "owner" payments at the till) show as not assigned to anyone. Role `partner` has only `ledger.partner_own` and sees the statements of partners linked to their sign-in. Cloud only: no row reaches a venue's server.

Open: one profit for the whole company, not per legal entity or branch.

## Speed

- Balances come from `ledger.month_total` (what each account moved each month, per branch the amount counts for) plus
  the lines of the part months at the ends. A trigger fills it when a transaction commits; `balances()` asks for the
  pending ones first. `select ledger.recount_months()` works it out again.
- Profit figures are read as one sum per day and kind; costs that cover a month are read one by one, as before.
- Queries over lines and entries name the company, or PostgreSQL does not use their indexes (`docs/PERFORMANCE.md`).

## Renewals in the cash forecast

Licences and permits that run out in the 13 weeks (`licenceRenewals` in compliance) and the staff's papers and flight tickets (`staffRenewals` in people, by date and kind, no names) are listed under the forecast. Those with a cost are taken out of their week; those without are listed and not counted. Licence costs are typed there (a setting per branch, `compliance.renewal_costs`, needs `compliance.manage`); staff prices on Team, Cost ahead. A fee also entered as a bill or repeating cost would be counted twice.
