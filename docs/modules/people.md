# People

Staff files, training, rota, attendance, leave, payroll, the bank's wage file, announcements and opening and closing checklists.

## What it does

| Part | Where |
| --- | --- |
| Staff files, documents with expiry reminders, pay and bank details, import from a spreadsheet | Team, Staff |
| Health cards, training and the certified person in charge | Team, Training |
| Week plan with warnings, templates, swaps, labour cost against expected sales, suggested shifts, moving a shift by finger or keyboard | Team, Rota |
| Messages to the team in several languages, with who has read them | Team, Announcements, `/my` and the clock screen |
| Clock in and out, breaks, corrections that keep the original | `/clock` on a till or tablet, or the phone inside the branch |
| Leave and public holidays | Team, Leave |
| Payroll: draft, what changed, approve, lock, wage file, payslips, advances, end of service | Team, Payroll |
| Sales per person and hour, labour cost per day | Team, Performance |
| Checklists with photos | Team, Checklists |
| Shift handover: what broke, what ran out, who is unhappy, signed by the next shift | `/my`, Team, Handovers |
| First shift of a new person: short tasks, signed off | `/my`, Team, First shift |
| What each person will cost in the next twelve months | Team, Cost ahead |
| Who worked too much: late nights, short rests, long weeks | Team, Attendance |
| "How was your shift?", one tap with no name | `/my`; results on Team, Attendance |
| A person's own shifts, swaps, hours, leave, payslips and papers running out, as a phone app in nine languages | `/my`, `/clock`, payslip |

Law figures with date and source are in `packages/uae-rules/src/labour.ts` and `holidays.ts`.

## Decisions

- An approved payroll is locked. Approving works the month out again first.
- Hours or leave that change after approval are put right in one of the next three months, and shown as a warning.
- Gratuity paid to a leaver is part of gross pay. The `gratuityFils` of the payroll event is the change of the provision and may be negative.
- Tips paid through payroll are in gross pay and also in `tipsFils`, so the ledger can clear the tips it holds.
- Nobody gives themselves money, approves their own request or takes over another person's staff file.

- A suggested rota expects guests from the payments of the last four same weekdays (a bill counts the guests for its hour and the hour before) and from bookings. It fills the numbers typed under staffing, and waiters and cooks by guests per person. It proposes nothing a labour rule forbids; what nobody may work stays an open shift. A person accepts it, and it arrives as a draft.
- Hours that arrive after a month is locked count in the next month's sharing of tips and service charge, in the branch where they were worked. Nothing is taken back from anybody.
- Approving refuses when the split between people changed since the draft, even when the total did not.
- An open swap shows what it would newly break (the rota's own rules, for both people), added overtime, the shortest rest next to that shift and, with both people's pay, the change in wages. Anything beyond overtime has to be accepted by the manager to approve. The colleague asked sees their own part, without pay. The research holds no legal minimum rest between shifts, so rest is a figure, not a rule.
- Each person sees on their pay tab how this month's tips and service charge are split, what has been collected, their counted hours and their own part, worked out by the rule payroll uses (`branchPool`). Nobody else's part is shown. Hours that arrive after a month is locked are not in this running figure.
- A sent line cancelled as "Entered by mistake" brings the person who cancelled it, if they take orders, a three-line lesson on checking an order; not again within seven days or while it is unread. A manager gives the others (offering one thing more, asking about allergies) by hand. A missed upsell is not noticed by itself: nothing records what was or was not offered.
- Team messages on `/my` go to everyone, one job, the people on one day's shifts, or back to one person. A new one alerts only those at work at that moment (a published shift covers it); nobody's phone rings off duty. Managers can read all of them.
- Staff write these short messages on `/my`. A reader has a note put into their own language by the company's model when they ask; the words as written stay beside it. A note with a telephone number or email address is never sent; a guest's name cannot be detected, so the form asks not to write one. Notes on order lines are not translated: they can hold a guest's allergy and name.
- Help: managers write the venue's procedures (`/team/procedures`). On `/my`, Help searches them by words (no model needed) and walks through a printer or sign-in check, with the printers of the branch and whether the venue computer answers. With a model on, a question is answered from the procedures only; an answer that names none of them is not shown. The search works in the language the procedures are written in.
- Hiring: an opening per branch with a public link (`/jobs/<id>`), a short form, a list, and Hire, which makes the staff file and deletes the application. Telephone and email are sealed, applicants are never copied to a venue server, and a daily job deletes those older than the company's choice (180 days unless changed).
- A training record is a staff document of kind food training with its course and provider.
- Health cards and training reach compliance by themselves (`people.certificates_changed`, `certificatesOfBranch`).

- Staff screens (`/my`, `/clock`, the payslip) can be read in nine languages. The choice is kept on the device for each person. Texts are in `shared/i18n/staff/<language>.json`, and what is missing shows in English. A new text on these screens goes into all seven files (`staff.test.ts`).

## Shift handover

Whoever ends a shift writes on `/my`; anyone else who comes in signs "I have read it". Handovers and signatures are only added. Staff see the last three and any unsigned one from the past week; managers see thirty days with who signed (`/team/handover`). Telephone numbers and email addresses are refused; a guest's name cannot be detected, so the form asks for the table number. A manager is alerted when something broke or a guest is unhappy, with no details in the alert.

## First shift

A manager starts it for a new person who has a sign-in. The list is short and depends on the job. Clocking in and, for people who take orders, ordering, sending and paying on the practice till (`practisedSteps` in ordering) tick themselves; the rest the person confirms. A manager other than that person signs when all are done. Only practice shifts started after the first shift was started count.

## Cost ahead

Papers fall in the month they run out (the newest of each kind; an expired one falls now), the flight ticket on the anniversary of the start date from the first full year, and end of service as what the gratuity rule grows by each month, until the last day of somebody leaving. Prices are the company's own (`people.cost_prices`); a cost without a price is listed and left out of the totals. Nothing is guessed about a paper that is not in the file. It needs pay figures, so it is cloud only and for `people.view_pay`.

## Too much

From the clock of the last four weeks, wherever the person worked: days that ended after a late hour, rests shorter than a figure, and the most hours in any seven days. All limits are the venue's own (the research holds no legal shortest rest); the law's three-week limit stays in the rota and attendance warnings. A day with a missing clock-out counts for nothing. Managers are alerted once a fortnight per person. A venue server sees only its own branch's punches.

## How was your shift

A row holds its branch, its week and the answer. No name, sign-in or device; a random id; the platform's time stamps are replaced by the start of the week (trigger `zzz_blur`); no audit line, alert or live message. Only finished weeks are shown, and only from five answers. Limits of this: one answer a day is held by the device only, so a person who clears it can answer again; someone with direct access to the database and server logs could still guess from the order of writing.

## Law on working time and wages

- Rota warnings and the attendance rows check 144 hours in three weeks, two hours of overtime a day, the break after five hours and the limits on under-18s. Nobody under 15 can be taken on. In Abu Dhabi under-21s are kept off jobs that handle drink, and ordering refuses their alcohol sales.
- After approval, what the bank moved is recorded per person. The month is paid when nobody is short; 85% of all of it keeps the ministry's steps away. Day 16 and 21 are marked as disputed between sources.
- A delivery's card tip goes to its rider and stays out of the pool.
- A day split between two branches counts in each for the hours worked there, for the tip pools and for sales per hour. Pay and overtime are worked out on the whole day.
- The books see wages leave only when the whole month is paid: `people.payroll_paid` is one event.

## With a server in the venue

- Rota, clocking, corrections, leave, checklists and announcements work there without internet. Staff and training pages are read-only there and say so.
- Staff files, pay, bank details, documents, holidays and everything about payroll are changed in the cloud (`only: 'cloud'`).
- `people.pay`, `bank`, `staff_terms`, `payroll`, `payroll_line`, `adjustment`, `advance` and `advance_repayment` are `'up'` with no `branch_id`, so no venue holds them. Never add a column with that name to them.
- Account and document numbers are sealed. Scans and doctor's notes need a permission to open (`protectFile`) and are not handed to a venue server.
- Without those figures a venue server shows no labour cost and no Emirati target.
- A venue only has its own branch's punches. Someone who works in two branches can clock out in either. Hours are worked out in the cloud.

## Open

- A venue does not see shifts of other branches, so its 48 hour and rest day warnings count its own only.
- The suggested rota follows guests only for waiters and cooks. Other jobs follow the numbers typed under staffing.
- The suggestion has no sales history before this version: payments recorded earlier carry no hour.
- **Not checked by a person:** the Hindi, Urdu, Bengali, Filipino, Malayalam, Nepali and Tamil texts (`apps/web/src/shared/i18n/staff/`) are machine-made. Holiday names and what a person types stay as written. Sign-in, the manager screens and alerts are English and Arabic only.
- A scan of a health card stays in the staff file: compliance shows the dates only.
- To confirm with a labour adviser: deduction limits, probation, parental and bereavement days (not in `docs/research`), and the 2027 holiday and Ramadan dates (estimates until the company confirms them).
- National pension rates are settings. The wage file layout should be tried with the company's bank.
