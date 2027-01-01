# Ledger

**Does:** double entry posted from events, chart of accounts, closed periods, profit today, week and month, statements per branch, expenses, repeating costs and equipment, supplier payments and cheques, bank matching, 13 week cash flow, budget, corporate tax paper, export for outside accountants.

**Decisions**
- The database refuses unbalanced or changed entries. Corrections are reversing entries.
- Each source is posted once: unique on company, source type and source key. An invoice payment and `payments.captured` share the key.
- A late event for a closed day is booked on the first open day. A person is refused.
- Posting rules are pure functions in `domain/posting.ts`. `posting.test.ts` is the table an accountant reviews.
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
- Supplier bills arrive from purchasing; until it exists there is no way to enter a credit bill on screen.
