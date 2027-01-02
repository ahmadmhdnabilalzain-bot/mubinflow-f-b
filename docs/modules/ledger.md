# Ledger

**Does:** double entry posted from events, chart of accounts, closed periods, profit today, week and month, statements per branch, expenses, repeating costs and equipment, supplier payments and cheques, bank matching, 13 week cash flow, budget, corporate tax paper, export for outside accountants.

**Decisions**
- The database refuses unbalanced or changed entries. Corrections are reversing entries.
- Each source is posted once: unique on company, source type and source key. An invoice payment and `payments.captured` share the key.
- A late event for a closed day is booked on the first open day. A person is refused.
- Posting rules are pure functions in `domain/posting.ts`. `posting.test.ts` is the table an accountant reviews.
- Goods are booked when they arrive, at the agreed price. Their bill clears exactly that amount; what it asks more or less changes the value of the stock. So "Goods received, bill not yet in" only ever holds goods that wait for a bill. Supplier credits lower the value of the stock too.
- Food cost is taken at the price the owner chose (last bill, average), goods come in at what was paid. Every morning at 05:30 the cloud sets the books to what the shelves are worth (`stock-worth.ts`), so the gap lands in the food cost of the day before and not in the accounts of some later year.
- Equipment is paid from the bank and written off monthly. Cost is spread evenly, with no residual value.

**With a server in the venue**
- The books are kept in the cloud. The venue records its own branch's expenses and posts its own events. Everything else is cloud only.
- A journal line has `for_branch_id`, not `branch_id`: it goes where its entry goes, so salaries never reach a venue.
- Standard accounts have the same ids on every server (`platform.stable_id`).
- Reversals have stable ids, so an expense cancelled on both sides is undone once.
- A late sale for closed days is booked on its own date when the venue did not know of the closing.

**Open**
- Selling or scrapping equipment needs a manual entry for the value left.
- No loan schedule: enter instalments as repeating costs or expenses.
- No screen listing what account customers owe.

## Payroll, VAT and closing

- Wages: tips passed on clear what is owed to staff and are not a cost. Advances paid back clear `staff_advances`, the employee's pension share is owed to the pension fund with the employer's, and other deductions (fines, damage, meals, uniforms) lower the cost of salaries. The gratuity figure is the change of the provision and is negative when a leaver was paid out.
- Without a TRN no VAT is claimed: `application/vat.ts` is the one place, and every booking of money going out asks it.
- Writing an entry and closing a period share a lock, so nothing lands in closed days while they are being closed.
- The photo of a bill is protected: only people who may record expenses can open it.

## Speed

- Balances come from `ledger.month_total` (what each account moved each month, per branch the amount counts for) plus
  the lines of the part months at the ends. A trigger fills it when a transaction commits; `balances()` asks for the
  pending ones first. `select ledger.recount_months()` works it out again.
- Profit figures are read as one sum per day and kind; costs that cover a month are read one by one, as before.
- Queries over lines and entries name the company, or PostgreSQL does not use their indexes (`docs/PERFORMANCE.md`).
