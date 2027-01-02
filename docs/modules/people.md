# People

Staff files, rota, attendance, leave, payroll, the bank's wage file and opening and closing checklists.

## What it does

| Part | Where |
| --- | --- |
| Staff files, documents with expiry reminders, pay and bank details | Team, Staff |
| Week plan with warnings, templates, swaps, labour cost against expected sales | Team, Rota |
| Clock in and out, breaks, corrections that keep the original | `/clock` on a till or tablet, or the phone inside the branch |
| Leave and public holidays | Team, Leave |
| Payroll: draft, what changed, approve, lock, wage file, payslips, advances, end of service | Team, Payroll |
| Sales per person and hour, labour cost per day | Team, Performance |
| Checklists with photos | Team, Checklists |
| A person's own shifts, hours, leave and payslips | `/my` |

Law figures with date and source are in `packages/uae-rules/src/labour.ts` and `holidays.ts`.

## Decisions

- An approved payroll is locked. Approving works the month out again first.
- Hours or leave that change after approval are put right in one of the next three months, and shown as a warning.
- Gratuity paid to a leaver is part of gross pay. The `gratuityFils` of the payroll event is the change of the provision and may be negative.
- Tips paid through payroll are in gross pay and also in `tipsFils`, so the ledger can clear the tips it holds.
- Nobody gives themselves money, approves their own request or takes over another person's staff file.

## With a server in the venue

- Rota, clocking, corrections, leave and checklists work there without internet.
- Staff files, pay, bank details, documents, holidays and everything about payroll are changed in the cloud (`only: 'cloud'`).
- `people.pay`, `bank`, `staff_terms`, `payroll`, `payroll_line`, `adjustment`, `advance` and `advance_repayment` are `'up'` with no `branch_id`, so no venue holds them. Never add a column with that name to them.
- Account and document numbers are sealed. Scans and doctor's notes need a permission to open (`protectFile`) and are not handed to a venue server.
- Without those figures a venue server shows no labour cost and no Emirati target.
- A venue only has its own branch's punches. Someone who works in two branches can clock out in either. Hours are worked out in the cloud.

## Open

- Announcements to staff in several languages, training records beyond the food handler document, a rota suggested from expected guests, and importing staff from a spreadsheet are not built.
- A venue does not see shifts of other branches, so its 48 hour and rest day warnings count its own only.
- Hours that arrive late do not change the month's sharing of tips and service charge by hours.
- To confirm with a labour adviser: deduction limits, probation, parental and bereavement days (not in `docs/research`), and the 2027 holiday and Ramadan dates (estimates until the company confirms them).
- National pension rates are settings. The wage file layout should be tried with the company's bank.
