# Ledger

**Does:** double entry posted from events, chart of accounts, closed periods, profit today, week and month, statements per branch, expenses, repeating costs and equipment, supplier payments and cheques, bank matching, 13 week cash flow, budget, corporate tax paper, export for outside accountants.

**Decisions**
- The database refuses unbalanced or changed entries. Corrections are reversing entries.
- Each source is posted once: unique on company, source type and source key. An invoice payment and `payments.captured` share the key.
- A late event for a closed day is booked on the first open day. A person is refused.
- Posting rules are pure functions in `domain/posting.ts`. `posting.test.ts` is the table an accountant reviews.
- Equipment is paid from the bank and written off monthly. Cost is spread evenly, with no residual value.

**Open**
- Selling or scrapping equipment needs a manual entry for the value left.
- No loan schedule: enter instalments as repeating costs or expenses.
- No screen listing what account customers owe.
- Supplier bills arrive from purchasing; until it exists there is no way to enter a credit bill on screen.
