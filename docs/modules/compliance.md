# Compliance

Licences and permits, food safety checks, equipment, traceability, incidents, inspections, and the rules for selling alcohol and shisha. The specification is `docs/research/02-uae-food-safety-licensing-labour-privacy.md`.

## What it does

| Part | Place |
| --- | --- |
| The rule book: what a branch needs, checks, limits, incident guides | `packages/uae-rules/src/licences.ts`, `safety.ts` |
| A branch's own list, made from its record and a few questions | `application/setup.ts`, `items.ts`, page Licences and permits |
| Checks, equipment, schedules, limits, chemicals | `application/checks.ts`, pages Food safety and `/safety` on a tablet |
| Batches, tracing, recalls | `application/trace.ts`, page Traceability |
| Incidents, inspection visits, inspection mode | `incidents.ts`, `visits.ts`, `inspection.ts` |
| May the branch serve now, ID checks | `application/serving.ts` |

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

## Open

- Temperature sensors. Readings are typed.
- No municipal platform has an official way to send records.
- A recall leaves out dishes whose recipe had none of the ingredient. It does not know how much of a batch each dish used, and a dish with no recipe stays listed. Guests to tell are those with a profile.
- Nothing is deleted when a retention period ends. Records are append-only by design, and removing books is an owner's act, not a job. A legal hold (`/settings/subscription`) also stops guests being erased when an account closes.
