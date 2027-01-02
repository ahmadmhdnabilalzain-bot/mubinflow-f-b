# Compliance

Licences and permits, food safety checks, equipment, traceability, incidents, inspections, and the rules for selling alcohol and shisha. The specification is `docs/research/02-uae-food-safety-licensing-labour-privacy.md`.

## What it does

| Part | Place |
| --- | --- |
| The rule book: what a branch needs, checks, limits, incident guides | `packages/uae-rules/src/licences.ts`, `safety.ts` |
| A branch's own list, made from its record and a few questions | `application/setup.ts`, `items.ts`, page Licences and permits |
| Checks, equipment, schedules, limits, chemicals | `application/checks.ts`, pages Food safety and `/safety` on a tablet |
| Batches, tracing, recalls | `application/trace.ts`, page Traceability |
| HACCP plan, visits, illness, cameras, rating | `application/haccp.ts`, `records-book.ts` |
| Incidents, inspection visits, inspection mode | `incidents.ts`, `visits.ts`, `inspection.ts` |
| May the branch serve now, ID checks | `application/serving.ts` |

## Fines book

`/compliance/fines` (E90). A fine is a row (`compliance.fine`); objection, its answer, payment, the action against a repeat and a withdrawal are steps that are only added (`compliance.fine_step`), one of each kind per fine with a stable id, so a fine is not paid twice, not even from two servers. A violation with a fine, typed at an inspection visit (or read from a report, E89), comes into the book by itself. The state is worked out in `domain/fines.ts`.

- One notice number per authority is taken once. Alerts go out 7, 3, 1 and 0 days before the day to object or pay, and once when it has passed.
- A payment from bank, safe, petty cash or the owner's own money emits `compliance.fine_paid`; the ledger books it to 6370 "Fines and penalties". "Already in the books" books nothing.
- Fines carry no VAT. They are not added back in the corporate tax paper by themselves: the accountant types the add-back there.
- Deadlines are typed from the notice. No law figure about objection periods is assumed.

## Walk round the walls

`/compliance/walk` (E93). What must be seen is in `packages/uae-rules/src/wall.ts`, each with source and confidence; the research found a duty to hang only a few (Zadna rating, RAK food safety in-charge, shisha age sign, pork sign, allergen and price information), so the rest say so and a manager can mark them not needed. A venue adds its own. A look is a row only added (`compliance.wall_check`) with a photo; "it is there" without one is refused. A renewed certificate, an expired one, or 30 days (a product choice) ask for a new look. Staff with `compliance.record` can walk.

## For other modules

- `mayServe(ctx, { kind, at?, channel? })`: ask before an alcohol or shisha item is added. Ordering does so for every line, whoever adds it, so the till, the guest's phone and the shop need not.
- `setUpCompliance(ctx, branchId, answers?)`: safe to repeat. For the setup wizard.
- `complianceStatus(ctx)`: what needs attention, most urgent first. For the home page.
- `eventReadiness(ctx, { date, name?, ticketed? })`: permits needed before an event.
- Events `compliance.batch_blocked`, `compliance.batch_released` and `compliance.batch_disposed`, on the server that runs the branch. `blockedStock(ctx)` gives the stock batches that must not be used now.

## Decisions

- Health cards and training are typed once, in the staff file. Compliance adds them to the branch's list (`application/staff-certificates.ts`) on the server in charge of the branch: on `people.certificates_changed`, when rows arrive, and daily at 05:00. A newer certificate adds a record, a manual newer one stays. Numbers and scans are not copied. Someone who left, or a certificate taken off the file, no longer counts. Two people of one name get a mark each.

- Every rule carries a source, a start date and how sure the research is. Unsure ones say "check with the authority".
- A venue may make a limit or a schedule stricter, never looser than the rule.
- Records are only added. A correction is a new record that shows the old one. The server's time is the time of the record.
- A missed time cannot be filled in later. What is checked late is recorded as its own reading.
- Missed checks are not stored. They are worked out from the schedules, so changing a schedule ends the old one and starts a new one.
- A time before the branch's closing hour belongs to the day before.

## With a server in the venue

- All tables are `'up'` and carry their branch. The venue has its papers and history, also from before it was connected, and cannot write another branch's records.
- The server in charge of the branch keeps its list (05:00) and warns of missed checks (every 15 minutes), also offline. Licence and deadline reminders are sent once, by the cloud (08:00).
- The calendar of all branches is not tied to one, so the cloud answers it. A venue server lists only its own branch.
- When a branch is changed, such as getting an alcohol licence, its list follows at once: in the cloud, and at the venue when the change arrives there.
- What both servers can make (list entries, schedules, renewal ticks, recalls) gets an id from `platform.stable_id`.
- A lot blocked at a venue is blocked in the other branches by the cloud when the block arrives. Releasing is done branch by branch unless the person may release in all of them.

## Food law controls

- Food out of temperature (2 h hot, 4 h cold) and thawing are timers: a start and an end, like cooling. The thawing figure (72 h) is unsure, so each branch confirms or changes it. Reheated food is not cooled again unless the person says it is a new batch.
- What is refused or accepted in spite of a problem at the door, and deliveries to guests out over 30 minutes (Dubai), become `delivery` records, filled from `purchasing.goods_deviation` and `channels.delivery_overtime`.
- A lapsed supplier licence warns; in Dubai it blocks until somebody who may approve orders says why. Pork in Dubai needs the permit, and a stand-alone restaurant or café cannot sell it.
- Ramadan is applied only once the branch has typed the dates and hours of that year's circular (page Alcohol and shisha).
- The alcohol sales report is filled from the tax events, so it starts with the first sale after this version. "In stock" is now, not the end of the period. A set menu counts only when the item itself is marked as containing alcohol.

## Food safety system

- HACCP plan (`application/haccp.ts`, tab on Safety records): steps with hazards the owner judges. It is signed off only when every hazard has likelihood, severity and control, and every critical point a limit, monitoring and action. Each signature keeps the plan as it was.
- Contractor visits, illness reports (sealed, `compliance.manage` only, never deleted), camera flags (Dubai, warns at 3 a day unless changed) and the Zadna rating with its sign (`application/records-book.ts`).
- A blocked lot reminds daily until "Authority informed" is recorded.
- A branch can save the tablet's position with each check. It is off until switched on.
- Food sent out for delivery has its own check, and another company's riders are held to the same 30 minutes.
- Menu rules and the pork station are in catalog and ordering: calorie evidence, children's healthy share, recipe approval (cleared by a recipe change), Nutri-Mark.

## Papers, drink and Ramadan

- A line can carry a warning while in order: refresher a year on, insurance shorter than the work permit, contract with no approved firm, person in charge to replace. Dubai's 45 days are counted from when the leaving is seen.
- A vehicle is stopped at dispatch only where the branch says it moves food in its own vehicles, the permit rule is certain (Dubai) and the driver has a plate.
- Table code and kiosk menus leave drink out until the owner lets guests order it.
- Alcohol hours can differ by weekday and be extended for one date. "Food available" (Abu Dhabi) is the kitchen hours the owner types. Dubai nightclubs close in Ramadan only when the owner says the circular does.

## Open

- Zadna level names, FoodWatch's record layout, the MoHAP sodium, sugar and fat figures and the camera programme's own flags: not available.
- The inspection page does not yet gather the HACCP plan, visits or camera flags. They print from their tabs.

- Temperature sensors. Readings are typed.
- Courier riders' time on the way is not watched, only our own drivers.
- No municipal platform has an official way to send records.
- A recall leaves out dishes whose recipe had none of the ingredient. It does not know how much of a batch each dish used, and a dish with no recipe stays listed. Guests to tell are those with a profile.
- Nothing is deleted when a retention period ends. Records are append-only by design, and removing books is an owner's act, not a job. A legal hold (`/settings/subscription`) also stops guests being erased when an account closes.

## Repair or replace (E68)

Each machine of Safety records, Equipment can carry when it was bought, what a new one costs and its expected life; each repair or service what it cost and how many days the machine was out. From the last twelve months the list says keep, watch or replace (`domain/equipment-life.ts`). Watch: repairs at a quarter of a new one, two repairs, a week out of use, or past its life. Replace: repairs at half a new one; or past its life with two repairs or that quarter; or three repairs with two weeks out. It is our rule of thumb, shown with the figures, not a law figure or an engineer's judgement. The costs are a record only and are not booked: the repair bill is entered under purchasing as before. Open: no reminder when a machine turns to replace; the equipment kinds are the food safety ones, so a coffee machine is "Other".
## Frying oil by use (E62)

Each fryer in use (`compliance.equipment` of kind `fryer`) has a tile on `/safety`. "Oil changed" writes the change (`compliance.oil_change`, only added); from then on the dishes whose preparation area is "fryer" that were sent to the kitchen (`compliance.sent_line`) are counted as baskets (portions a basket: the venue's figure). A manager sets after how many baskets the oil is changed; when reached, the kitchen screen shows a bar and the manager is told once. "Check the oil" records the ordinary `frying_oil` safety check against that fryer. No law figure: the limit is the venue's own.

Open: sales do not say which fryer a portion went into, so fried portions are shared evenly; fried options on other dishes and dishes cancelled after frying are not told apart; no test of the oil itself (a meter) is read.

## Inspection reports (E89)

A visit keeps the authority's paper (photo or PDF, shown in the page), its words, and each remark with who fixes it, by when and a photo of the repair. Reports are found by words, authority, dates and branch; grades are listed over time for each branch. Open remarks show on the owner's home page.

`Read the paper` sends the file to the company's AI account from the queue. The answer only fills empty fields of the form, and a person saves it. Without an account, typing works the same. In tests and demos a practice model answers (`MF_AI_PRACTICE`). The result of the visit (passed or not) is never taken from the paper.

Open: a photo of the repair is asked for on screen but not demanded, and who fixes a remark is a name, not a staff account, so that person is not notified.

## Report shelf (E91)

`/compliance/reports` lists every ready-made report from one register (`packages/contracts/src/compliance/report-shelf.ts`), only those that fit the branch (emirate, licences, VAT number) and the person's rights. Dated ones show the period, the due day and whether it is done: a VAT return is done when filed, the others are ticked by hand. A fee statement whose due day no source states says "ask the authority". Nothing is sent from here.

A new page of money, compliance or the team must be put on the register or named in `apps/web/src/features/compliance/report-shelf.test.ts`.

Open: there is no ready-made shisha report, so none is listed. The corporate tax date assumes the return is due nine months after the year end set in the books (reported, not read in the official text).
## Repair or replace (E68)

Each machine of Safety records, Equipment can carry when it was bought, what a new one costs and its expected life; each repair or service what it cost and how many days the machine was out. From the last twelve months the list says keep, watch or replace (`domain/equipment-life.ts`). Watch: repairs at a quarter of a new one, two repairs, a week out of use, or past its life. Replace: repairs at half a new one; or past its life with two repairs or that quarter; or three repairs with two weeks out. It is our rule of thumb, shown with the figures, not a law figure or an engineer's judgement. The costs are a record only and are not booked: the repair bill is entered under purchasing as before. Open: no reminder when a machine turns to replace; the equipment kinds are the food safety ones, so a coffee machine is "Other".
## Frying oil by use (E62)

Each fryer in use (`compliance.equipment` of kind `fryer`) has a tile on `/safety`. "Oil changed" writes the change (`compliance.oil_change`, only added); from then on the dishes whose preparation area is "fryer" that were sent to the kitchen (`compliance.sent_line`) are counted as baskets (portions a basket: the venue's figure). A manager sets after how many baskets the oil is changed; when reached, the kitchen screen shows a bar and the manager is told once. "Check the oil" records the ordinary `frying_oil` safety check against that fryer. No law figure: the limit is the venue's own.

Open: sales do not say which fryer a portion went into, so fried portions are shared evenly; fried options on other dishes and dishes cancelled after frying are not told apart; no test of the oil itself (a meter) is read.

