# Insights

**Does:** the owner's home page, reports (sales, menu, profit, staff, money, branches) with Excel, CSV and print, alerts, a summary at closing time, and a sales forecast.

## Where the numbers come from

| Figure | Source | Table |
| --- | --- | --- |
| Sales, VAT, charges, discounts, refunds | `tax.invoice_issued`, `tax.credit_note_issued` | `sale`, `sale_line` |
| How it was paid | invoice payments, `payments.refunded` | `tender` |
| Ingredient cost | `stock.sale_costed`, `stock.value_changed` of kind `sale_reversed` | `cost`, then shared onto `sale_line` |
| Cancellations, bill prints, discount reasons, drawer counts | events of ordering and payments | `void`, `bill_print`, `discount`, `drawer_count` |

`apps/api/test/till-to-reports.test.ts` ties the reports to the ledger and the VAT return to the fils. Change a figure only with it in view.

## Decisions

- **The first three groups are copies.** They do not sync (`'none'`): each server works them out, from events where the sale was made and from the documents when `sync.rows_arrived`. `POST /insights/rebuild` (button under Settings, Alerts) works them out again, which also covers sales made before this module.
- **The last group is the record itself** (`'up'`): it is not rebuilt, and travels to the cloud.
- A cost and its sale arrive in either order. `settleCost` runs after both and shares a line's cost over the bills that sold it.
- A credit note carries no cost: the food was used. An invoice issued again to correct its buyer carries none either, and is neither a sale nor a refund.
- Profit per dish is net price minus ingredients (packaging is an ingredient), app commission and card fees. The two rates are the owner's own, zero until entered.
- Net profit of the business is the ledger's figure, so it is shown only in the cloud and to people with `ledger.view`.
- Alerts are raised only by the server where the thing happened. A second server raising the same one would clash on the notification's key.
- Dishes to expect (`domain/demand.ts`, `/reports/dishes`): per dish and part of the day. Eid learns only from Eid and a holiday from the same holiday. Under three comparable days it says so and shows nothing. Bookings above the usual guests raise every dish; accepted catering events are added dish by dish (`eventDishes` of segments).
- Prep and staff (`/reports/prep`): expected dishes go through `jobNeeds` and `stockList` of stock into what to make, what to fetch and what is short; the shifts the rota lacks come from `suggestedShifts` of people, which already reads bookings. Nothing is written: the person plans in the rota.
- What if (`/reports/what_if`): `costsIf` of stock works out recipe costs with a changed buying price or portion, and insights sets them against what sold in 28 days. Same number sold is assumed and said. Under seven trading days it is called a rough guess.
- Why branches differ (`/reports/why_branches`): each branch against the one selling most a day. Fewer bills and smaller bills add up to the gap exactly; the other causes are rates worse than the leader's, priced on the branch's own sales. Under seven trading days a branch is not judged.
- Suggested actions (`/reports/actions`): from `dishCosts` of stock and four weeks of sales. A price goes up at most 15% in half dirhams; a dish that would still lose money is proposed for taking off. Approving uses the catalog's own rules and permissions, and is refused if the figures moved meanwhile. Decisions quiet a dish for 30 days.
- Ask (`/reports/ask`): `domain/question.ts` reads a question into a report, days, branch and dish; `application/ask.ts` runs that report and returns its own figures, so no number can be made up and permissions are the report's. A language service replaces the reader with `setQuestionReader`.
- Build your own (`/reports/custom`): safe choices over the existing builders.
- Forecast: the same weekday over up to eight weeks, newest weighted most. Ramadan days learn only from Ramadan days, holidays from holidays.
- Lost sales (`/reports/lost`): three things the system sees. A dish off sale, from `insights.outage` (written from `catalog.availability_changed`): what it usually sold in those hours on that weekday over four weeks, at its own net price, leaving out days it was off too. Food cancelled after the kitchen kept it past its time plus 10 minutes (`ordering/application/lost.ts`). Parties who left the waiting list, at the usual spend per table guest. Not seen: a dish that was never marked sold out, a caller told the evening is full, a party that turned away at the door without being written down.
- Plans (`/reports/plans`, needs `ledger.view`): against the last four full weeks of one branch's books. Opening hours are read from what sold (an hour counts when it sold on a quarter of the trading days). Wages are spread evenly over the selling hours. Earlier hours get a sales figure only from a branch already open then; otherwise only the added wages and the daily sales that pay for them. A new branch is a share of an existing one, with its own rent and set-up cost if typed. Nothing is saved.
- A branch whose own server has been silent for three minutes is not in the cloud's figures (`/insights/reach`, faults 273 and 276): Home, every report whose period reaches the gap, the profit page and the scheduled report's message say which branch and since when; Home no longer says the whole day is counted; after closing time the cloud says that the day has not come in. A venue's own server shows its one branch by name, with the cloud address for the others.

## Three things today (E77)

- The home page shows at most three things, most money first (`domain/three.ts`, `application/three.ts`): a price to raise or a dish to take off (the suggested actions, worth a month), a company late paying (the overdue figure of its account), somebody to send home before extra time (tonight's hint), a dish off sale (lost sales of today) and cash missing at yesterday's count.
- Each figure is the one its own page shows. Under 5 dirhams nothing is listed. "Not today" (setting `insights.put_off_today`) hides a thing until the next trading day, for the person who pressed it only.
- The price and take-off buttons change the menu through the same rules as the suggested actions. The others open the page where it is done.
- Each person sees only what their rights allow. Money owed and the send-home hint are worked out in the cloud.

## Why a figure is what it is (E88)

- Every money, count and quantity figure of the sales, dish, method, tax, branch and own reports, each row and each total, opens into the bills behind it (`application/why.ts`, `/insights/why`); a bill opens into its lines. Today's sales on the home page too. `why.test.ts` asks for every such figure of a traded evening and checks that the bills add up to it.
- The sources pick rows with the same conditions as the report. Change a report's conditions and change its source with it.
- The first 500 bills are listed, the rest is added up on one line.
- Figures from the books open in the books: the profit page as before, now with older entries added up, and each line of the profit and loss statement.
- Not opened: percentages and averages (their parts are), the share of card fees and commission in the profit reports, prime cost and full net profit (worked out from the books day by day), the balance sheet and trial balance, the boxes of the VAT return (the tax report lists the same bills).

## Break-even clock (E78)

- Part of tonight's profit: the sales that cover the day's whole wages and running costs (`breakEven`), when they were reached, and before that when to expect it: the rest of the day as the same weekday usually sells over eight weeks (`domain/clock.ts`), to the five minutes. Under two earlier days no time is given. Before the first sale the share of each dirham left for costs is that of the last four weeks of the books.
- Shown to whoever sees profit (`ledger.view`, cloud).

## Before and after (E80)

- `/reports/changes`: price changes (the menu's own history; more than five in a day are one change), people joining and leaving (only for whoever sees the staff list) and changes noted by hand (`insights.change_note`, right `insights.plan`).
- Judged 30 days after: the 28 days after beside the 28 before, trading days only (`domain/compare.ts`). The movement of the other branches, or for a dish the other dishes, is taken out. "Cannot tell" under 7 days a side or when the difference is within chance.
- Opening hours and shifts are not noticed by themselves: they are noted by hand.

## Try a price (E79)

- `/reports/trials`: a fixed price rule of the menu for one dish and one branch, from tomorrow for 14 trading days, so the old price returns by itself, on any server. Only by the people who may change prices; one trial per dish and branch at a time.
- The answer compares the dish's money a trading day (after ingredients where every sale has a known cost) with the four weeks before, against the same dish in the other branches, or else the other dishes. Portions per 100 bills and guests are shown. "Cannot tell" when under 20 portions sold, under 7 trading days, or within chance.
- "Keep" takes the end date off the rule; "stop" ends it.

## What a seat earns (E81)

- `/reports/seats`, one branch: sales before VAT of the bills on tables (the figure of the sales report by table), per table, area, and weekday and hour, per seat and trading day. A party on pushed-together tables shares its money to the fils. A table under half the median table a seat is pointed out, only after 14 trading days.
- The hour is the hour the bill was paid, not how long people sat. Tables are matched by name, so a renamed table's earlier bills are shown as on a table that is gone.

## What is on in town (E84)

- `/reports/town`: matches, concerts, school holidays, long weekends, typed or brought in from a sheet (`insights.town_event`). Public holidays are already known.
- What one did: its days against what that weekday would have brought without it (`domain/town.ts`). The next one of the same name is expected to do the same; another of its kind only after three days of that kind. Never more than double or less than half.
- The forecast, dishes to expect and so the prep list and missing shifts include it; ordinary days are learned without event days.

## Neighbours' prices (E83)

- `/reports/neighbours`, per branch, noted by hand (`insights.neighbour_price`). Ours is the price on that branch's menu for a table now (a running offer included), theirs the newest per place; the comparison is against the middle one. Noted over half a year ago is marked.

## Alerts outside the app (`apps/api/src/platform/notices`)

`ctx.notify()` is the only way in, so every module has it. A handler of `identity.notification_raised` writes one delivery per person and way; one loop sends them.

- **Who sends:** the cloud, or a venue that has none. A linked venue raises and the cloud plans when the row arrives, so nothing leaves twice.
- **A locked screen** shows the kind's title from `contracts/src/shared/notices.ts` and the branch. Push, WhatsApp and text carry no more. Email adds `away`, which the caller writes and which never names a guest or an allergy. A new kind gets its two titles there, or it shows as "Something needs your attention" and cannot be chosen.
- **Web Push** is our own (RFC 8291 and 8292, checked against the RFC's example). The server's key pair is made once and kept in `platform.server_key`: lose the database and every phone has to turn alerts on again.
- **Quiet hours** hold back everything except `critical`.
- **Email** is the company's one account, `platform.mail_account`, set under Purchasing. **WhatsApp and text** go through the inbox, text `staff_alert`.
- Scheduled reports are made with the receiver's own rights (`application/schedules.ts`) and written by `infrastructure/xlsx.ts`.

## Speed

A million sale lines over two years (`MF_SCALE_LINES=1000000`, `scale.test.ts`): home 0.9 s, every report of a month under 0.4 s, two years under 0.6 s, the list of all discounted bills 2.4 s.

## Open

- Web Push, the email service and WhatsApp were never tried against a real service or an iPhone.
- The WhatsApp text `staff_alert` must be approved by Meta before staff who have not written in 24 hours can be reached; text messages work without.
- Lost sales counts only outages from the day it was installed, and dishes, not single options.
- A dish's section in the section report is the one it is in today.
- A till is noticed as offline only if it has called since the screens were updated, and while orders are open.
- Holiday dates for 2026 are estimates. A company corrects them under Team, Leave.

## How we compare

`/reports/compare` (E85, cloud only). Each company that agreed (`identity.manage_company`) gets, on the 3rd and 4th of a month, one row per kind of venue for last month: average bill, food cost, discounts, cancellations (`insights.comparison_figure`). Venues under 50 bills and demo companies are left out. It is shown from the 5th, only with ten or more *other* companies of that kind (in the emirate, else in the whole UAE), as the middle and the middle half, rounded (`domain/comparison.ts`); no lowest, highest, count or name. Saying no deletes the company's rows. Reading other companies' rows happens in one place, `application/comparison.ts`, through the side pool.

Open: a venue's main kind is the first one of its branch; with few customers on the product no group is shown yet.

## Cameras

From a cancelled item, a refund, an opened drawer or a cash difference, one tap opens the venue's own camera system at that minute (`application/cameras.ts`). The owner writes one address per camera with `[start]`, `[end]`, `[date]` or `[time]` in it. Right `insights.cameras`; every opening is in the activity log; no picture is stored or passed on, no face recognition. An address with a password in it is refused. Never tried with a real camera system.

## Staff contests

A manager names a prize and the days, on sales without VAT or on portions of chosen dishes (`application/contests.ts`). Standings are read from the invoices each time, so a refund takes its share back. Alcohol cannot be chosen and counts for nothing. Staff see them on their own page; in a sales contest only their own money, with everyone’s places.

## Tonight's profit

- One figure on the owner's home: sales and ingredients from the books, wages of those clocked in (their day's pay by the hours worked, extra time on top), rent and the rest by the share of the day that has passed, fees by the entered rates. Without anybody clocked in, wages come from the last payroll.
- Estimates are marked. Break even: the sales whose margin covers the whole day's wages and running costs.
- The one hint: who could stop at the end of their normal day instead of running into extra time until the usual last hour of sales. Salaried time already paid is never called a saving. Nothing is done by itself.

## Energy and water (E67)

`/energy`. A UAE bill is a total for a month and shows no hours, so the page never pretends it does. Read in what a bill says (days, units, amount without VAT), from a supplier bill charged to Utilities in purchasing or typed from the paper. Read the meter when locking up and again when opening: from those pairs (2 to 36 hours apart, last 90 days) it works out what runs while the venue is shut, and gives the rest of the bill to the open hours. Each hour of an average day is shown with the sales of the bill's own days. Without readings the bill is spread evenly and the page says so. Nothing is booked: the money is in the books from the purchasing bill. Reading meters needs `insights.meter` (cashiers and kitchen too, who see no money). Open: smart meters are not connected; district cooling billed by demand is treated like the others.

## Worth a look (E74)

`application/exceptions.ts` reads what the signals already noted: cancellations after the bill, drawers opened without a sale (`payments.drawer_opened`), three or more discounted bills by one person for one guest, and refunds with no guest. Facts with links, never a judgement; right `insights.review_exceptions`; the person’s side is written beside a fact by whoever has the right. Drawer openings are noted from this change on.
