# The staff side, played for one month

Played: March 2027, which has the last eight days of Ramadan and Eid Al Fitr (9 to 11 March, estimated). The month is
in `apps/api/src/modules/people/month-play.test.ts`, so it runs again on every change. It goes through the API with
the clock moved day by day: PIN on a branch tablet, own phone inside the branch, rota, leave, advance, tips, leaving,
payroll, approval and the bank's wage file. The screens were not clicked through for this play; their own browser
journeys are in `e2e/people.spec.ts`.

## Who, and what each was paid

Expected figures were worked out by hand from `docs/research/02`, 1.3 to 1.5. AED.

| Person | What happens in the month | Calculation | Net |
| --- | --- | --- | --- |
| Amal, cook, 3,000 + 1,000 + 500 | Ramadan overtime, night overtime, a rest day and a holiday worked | 4,500 + 2h × 12.50 × 1.25 + 1h × 12.50 × 1.5 + 2 × (150 + 50) | 4,950.00 |
| Bilal, waiter, 2,400 | Clocks by phone in Ramadan, 25 minutes late once, shares tips | 2,400 + 815 of 1,055 minutes of 1,055.00 | 3,215.00 |
| Chen, cook, 3,000 | 18 days sick: 15 full, 3 half | 3,000 − 3 × 50 | 2,850.00 |
| Dina, cleaner, 2,000 | Advance of 2,000 over 4 months | 2,000 − 400 (a fifth of the wage, not the instalment of 500) | 1,600.00 |
| Elan, cook, 3,650 | Leaves on the 15th after 3 years and 15 days, 10 leave days owed | 3,650 × 15/31 + 10 × 3,650/30 + 2,555 × 1,110/365 | 10,752.80 |
| Farah, waiter, 2,400 | Works in two branches | 2,400 + 240 of 1,055 minutes of 1,055.00 + all 40.00 of the other | 2,680.00 |

Total gross 26,447.80, deductions 400.00, net 26,047.80. End-of-service held: down 6,903.99 (Elan's 7,665.00 comes
out, the others' month goes in). The wage file has one record a person with the right days, fixed and variable parts,
and a control record of 6 people and 26,047.80. Every figure matched to the fil.

## What was wrong, and is fixed

**A day split between two branches counted wholly in the first.** Someone who worked the morning at one branch and
the afternoon at another brought the afternoon's hours to the morning's tip pool, and none to the pool where they
worked them. In the test, AED 5.00 of tips went to the wrong person. Sales per hour by branch were wrong the same
way. Now each stretch counts where it was clocked in. Pay and overtime still come from the whole day.

## What the law asks and the product does not do

1. **A leaver cannot be paid within 14 days without approving the whole month early.** The final pay is due 14 days
   after the last day (research 1.3). It is paid with the month's payroll, due on the 1st: Elan, leaving on the
   15th, is due on 29 March. The settlement shows that date, but the reminder comes only after it has passed, and
   there is no separate final-pay run. This needs a decision: a run for one leaver with its own wage file.
2. An advance bigger than what a leaver's last pay can carry stays open, with nothing further to do in the product.

## Conventions to confirm with a labour adviser

- A part month is paid by calendar days (15/31); an unpaid or sick day is a thirtieth of the wage.
- Work on a rest day or holiday earns the whole premium however short it was.
- Ramadan's two hours come off everybody, in every job.
- Ramadan, Eid and the 2027 holiday dates are estimates until the company confirms them.
