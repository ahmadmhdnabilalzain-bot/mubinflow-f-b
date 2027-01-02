# A month as the seller

Played on stage-5 through the real API with a test clock, from 1 January 2027 to 3 March: twelve venues signed up, five took the smallest plan, one did not pay, one went up to the largest plan, one let support in, one asked to leave. The twelve-venue run was a throwaway script; what it found is held by tests that stay (`operator/month.test.ts`, `operator/two-servers.test.ts`, `e2e/seller-month.spec.ts`). The faulty update and the rule change were played in those tests, not in the twelve-venue run.

## What worked

- Trial, warning a week before, then the limits in their order.
- First invoices on the day the trial ends, numbered, due after 14 days. Payments recorded.
- A plan changed after an invoice: the difference is charged by the day on the next one (AED 644.38 for 28 days, checked).
- An unpaid invoice: office limited after 14 days, selling goes on.
- A leaving venue downloads its data, and its account closes on the day.
- A changed rule reaches the venues concerned, and the seller sees how many have read it.

## What was missing, and is fixed

Each had a failing test first.

| What the seller saw | Now |
| --- | --- |
| Nothing when a customer was leaving. After it left, it stayed on "Needs attention" as "Account limited: payment or plan" for good | "Leaving" with the day; a closed account shows the day and asks for nothing |
| Nothing when a customer let support in, and never the reason they wrote | "Support asked in", with the reason on the customer's page |
| A paying customer who was late was also "Trial ending: help them choose a plan" | "Payment late" only |
| Nothing when a new version did not start on a venue's computer, though the venue already sends that result to the cloud | "New version did not start", with the branch, until a later update goes in |

## Seen, not changed

- The seller sees how many read a rule, not who has not.
- A customer cannot write to the seller from the product other than by letting support in with a reason. Everything else is the support telephone.
- The seller is not sent a message for any of these. They show when the console is open.
- A failed update was tried with a record written on the venue's server, not with a real update that broke.

## Changed outside my module

`upkeep` now offers `updateTakenBack` to other modules. `payments/index.ts` registered three handlers twice after a join and the server did not start; the repeats are removed (`8eda5ec2a`).

No migration was needed.
