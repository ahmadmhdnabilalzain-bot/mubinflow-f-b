# The accountant's play

One quarter, January to March 2027, of a restaurant with a bar in Dubai, played through the calls the screens use, with every figure worked out by hand first: `apps/api/test/accounts-play.test.ts`. Run it with `npx vitest run apps/api/test/accounts-play.test.ts`.

## What was played

Opening balances; card, cash, gift card and deposit sales with a tip; a gift card sold and used; a deposit taken and used; a supplier bill and its payment; rent three times; January's payroll worked out, approved and paid; a card company payout with its fee; a delivery app order and its payout with commission; a credit note in February on a bill of closed January; a walk-out written off in the bar; the VAT return; three month ends; profit and loss, balance sheet, trial balance and cash flow.

## The figures, by hand and in the system (AED)

| What | By hand | System |
| --- | --- | --- |
| Food sales without VAT | 214.29 | same |
| Alcohol sales without VAT | 366.66 | same |
| Soft drinks (latte sold, then credited) | 0.00 | same |
| VAT on sales (box 12) | 29.05 | same |
| VAT on purchases (box 13) | 1,551.38 | same |
| Sales and purchases without VAT (boxes 1b, 9) | 580.95 and 31,027.50 | same |
| Gift card still to be used | 455.00 | same |
| Tip still owed to staff | 10.00 | same |
| Wages of January; end-of-service for 31 days | 4,000.00; 178.36 | same |
| Walk-out written off, VAT included | 55.00 | same |
| Bank at 31 March | 100,000.00 + 404.75 + 66.37 − 1,050.00 − 31,500.00 − 4,000.00 | same |
| Cash in safe and drawers | 5,520.00 | same |
| January after February's credit note | unchanged | same |

## What was wrong

1. **Fixed. Opening balances were shown as money received.** Entered inside the period against the opening balances account, the 105,000.00 appeared in the cash flow as money that came in, with an opening of nothing. The cash flow now starts from them. The check is in the play test and failed before the change.

## Where my own figure was wrong, not the system's

- The odd fil of a bill with food and alcohol goes to one of the two so that the bill's total is right: food 85.72, not 85.71.
- The 10.00 tip was not added to the payroll: nobody had clocked in, so there was nobody to share it with. It stays owed to the staff and the payroll draft warns of it.

## Not played

- Reverse charge, imports, corporate tax, loans, equipment, cheques and customers who pay later have their own tests and were not in this quarter.
- The walk-out's VAT stays in the return: relief for it is a setting of the bar that was left off.
