# Report: menu, compliance and rider rules

Asked by the lead after `people-rest`. Branch `claude/people-rest`.

## What is done

| Rows | Result |
| --- | --- |
| 7.4 | 9 done, 3 partly (7, 11, 13), 2 not asked (12 AI drawings, 14 translation) |
| 7.20 | 1, 2 and 5 done |
| Labour: rider rules | done |

**Menu.** Prices by floor area and guest group. Timed offers say until when, and a repeated round says when a price changed. Publishing lists what changed, keeps a version and can go back. Several dishes change at once, now or on a day. A new permission to publish, with a manager's PIN. Buy some get some, a package per head and coupons, with caps and stacking. Halal label. Both languages on the pro-forma bill and the kitchen screen. A menu pasted as text is checked like a spreadsheet.

**Compliance.** A recall leaves out dishes whose recipe had none of the ingredient and lists the guests to tell. A legal hold stops guests being erased when an account closes.

**Riders.** From 1 January 2027 no order goes to a rider without a permit in date. A branch whose drivers use cars switches that off.

## Waiting for something outside

| Row | Waits for |
| --- | --- |
| 7.4.7 crops per channel | the dishes package, which owns pictures |
| 7.4.11 photos in the library | photo hosts that can be reached |
| 7.4.13 reading a PDF or photo file | a text-recognition service |

## Decisions the lead should know

- Publishing is a record and a way back, not a separate draft: changes to a live menu show to guests at once.
- Nothing is deleted when a retention period ends. Removing books is the owner's act, and the tables refuse it.
- A discount given by a person on a dish keeps offers off that dish. Offers stop moving once money is taken.
- Offer caps are counted per server: a venue without internet does not see what other branches gave.
- Changes in other modules: ordering (offer discounts, coupon code, area on the order), channels (rider permit), operator (legal hold), stock (`ingredientsOfDishes`), guests (tags with the order's guest).
- Migrations: catalog 1103, 1104, 1110; compliance 1653.

## Joined with `claude/stage-5`

The rider permit is one field, `rider_permit`, with this package's rule; an expired vehicle registration blocks too. `ordering/application/offers.ts` is the slips of dishes, `promotions.ts` the offers on the order. Locale files were merged by key, the checklist by row.

## For a person to check

The Arabic texts added here are written by a machine.

## Proof (`b1d6c049`, with `claude/stage-4` merged)

| Check | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | pass |
| `pnpm db:types` on a fresh database | no difference |
| `npx vitest run` | 269 files, 2352 tests passed |
| `pnpm e2e --trace off` | 201 passed |
| `bash deploy/test.sh` on an image built from this code | all good |

New pages and panels were looked at in English and Arabic on the demo restaurant. Not looked at as pictures: the recall's list of guests, the till's offer line and the version history; they are covered by tests.

Building the image behind a proxy needs `--network host --build-arg HTTPS_PROXY=…` besides the `ca` secret.

### Proof after joining `claude/stage-5`

| Check | Result |
| --- | --- |
| lint, typecheck, build, `db:types` on a fresh database | pass (on `72beef23`) |
| `npx vitest run` | 334 files, 2668 tests passed (on `72beef23`) |
| `pnpm e2e --trace off` | 266 passed, 1 failed: the opening journey expected a confirm step on a first publish. Fixed in `170b9d8e` and run alone: passed |
| `bash deploy/test.sh` | all good (image built from `170b9d8e`) |

## Audit: a guest with a strict allergy, and the menu changing during service

The rows named for this round (7.4.1, 3, 4, 5, 6, 8, 9, 10 and 7.20.5) were already done. Each fault below has a test in `apps/api/test/menu-changes-in-service.test.ts` that failed first.

| What went wrong | Now |
| --- | --- |
| An allergen added to a dish did not reach an order that had it saved or held: no question, no warning | Asked again before it goes to the kitchen, and on the ticket |
| The same, for a dish the kitchen already had | The line, the ticket and the kitchen printer say it |
| Ending an offer took its discount off dishes already ordered, at the next change to the order | What was ordered while it was on keeps it |
| Changing an offer re-priced dishes already ordered | New terms count from the change |
| Offer hours were judged by the database's clock, not the app's | By the app's |
| A recall read only today's recipes, so a dish whose recipe had changed was ruled out | Every version and every stand-in used is read |

Allergens are only ever added to a line: taking one off the menu does not remove a warning already given.

Still open, for a person to decide: a dish already marked ready gets no new warning, and a recall reads the extras a dish offers now, not those it offered then.

### Proof of the audit (`3275ff3c`)

| Check | Result |
| --- | --- |
| lint, typecheck, build, `db:types` on a fresh database | pass |
| `npx vitest run` | 364 files, 2773 tests passed |
| `pnpm e2e --trace off` | 291 passed |
| `bash deploy/test.sh` | all good |

One run of `vitest` before the last fix had one failure, `channels/two-servers` "never cooks them later" (a 15 s wait on real time under load). It passed three times alone and in the next full run.
