# Report: staff, rota and payroll (people-rest)

## 1. Branch and last commit

`claude/people-rest`. Last code commit `12cbfa8`; this report is the commit after it. Level with `claude/stage-2` at the time of writing. Not merged, no pull request.

## 2. What a user can now do

- **Send announcements** to everybody, a branch or a job, in up to nine languages, and see who has and has not read them. Staff read them on their phone or at the clock screen.
- **Record a course once for several people**, see health cards and training in one place, and who is certified to be in charge of food safety. The same certificates appear on the branch's inspection list in Compliance without typing them again.
- **Import a team** from Excel or CSV, all rows or none, with the reason for each wrong row.
- **Ask for a suggested rota** from past sales by hour and bookings, within the labour rules, and accept all or part of it. It arrives as drafts.
- **Move a shift** by finger, mouse or keyboard.
- **Late hours** now weigh in the next month's sharing of tips and service charge once a month is locked. Nothing is taken back from anybody.
- See each person's average bill. The demo restaurant has attendance that fits its rota, certificates and an announcement.

## 3. Proof

Run on `12cbfa8` or, for vitest, build, database types, on the commit before it (the later commit changes only `playwright.config.ts` and one browser test).

```
lint        Checked 1012 files in 615ms. No fixes applied.
typecheck   tsc -p packages/core && ... && tsc -p .        (no errors)
db:types    Wrote apps/api/src/platform/db-types.ts        (no diff)
vitest      Test Files  93 passed (93)
            Tests       824 passed (824)
build       ✓ built in 963ms
e2e         85 passed (5.3m)
```

Screens were looked at with the demo restaurant, in English and Arabic, desktop and phone.

## 4. Not done, and limits

Everything in the brief is built. What it does not reach:

- The suggested rota follows the number of guests for waiters and cooks only. Other jobs follow the numbers typed under staffing.
- It has no sales history from before this version: earlier payments carry no hour.
- Announcements may be written in nine languages; the screens themselves are English and Arabic.
- Compliance receives the dates of a certificate, not its number or scan. Those stay in the staff file.
- Moving shifts by touch was tried with Chromium's touch emulation, not on a real tablet.
- The demo test takes about 89 s here, over the one-minute limit. It took 88 s on this machine before my change; the demo's attendance is held to three days in the test.
- Open as before: wage file layout not tried with a bank; deduction limits and some leave figures to confirm with a labour adviser.

## 5. Changes outside the module, and exports

| Where | Change |
| --- | --- |
| `compliance` | New `application/staff-certificates.ts`; handles `people.certificates_changed` and arriving `people.document` / `people.staff` rows; the 05:00 list job follows certificates; `addItem` gives a rule-book entry a stable id |
| `reservations/index.ts` | New export `bookedParties(ctx, from, to): Promise<{ businessDay, startsAt, partySize }[]>` for `ctx.branch` |
| `shared/ui/import-dialog.tsx` | A problem text keeps its line breaks |
| `contracts` | Event `people.certificates_changed { staffIds }`; permission `people.announce` (built-in manager role); people endpoints split into more files |
| `playwright.config.ts` | A second venue server (port + 2), because one can be connected only once |
| `demo` | Attendance, three past weeks of rota, certificates, an announcement; every demo employee now has a sign-in |
| Migrations | `1602` to `1605` |

Exported by `people/index.ts`: `certificatesOfBranch(ctx, branchId): Promise<{ current: StaffCertificate[]; working: string[] }>`.

## 6. For the lead

- **Decided, please confirm:** "late hours go into the next month" means they count in the next month's sharing. The alternative, sharing the locked month again, would take money back from people already paid.
- Custom roles that should send announcements need the new permission.
- `docs/CHECKLIST.md` rows 7.19.6, 7, 9, 10 and 11 can be updated after merging. I did not edit that file.

## Second round (asked by the lead)

### Test speed: not under 45 s

| | before | after |
| --- | --- | --- |
| `demo.test.ts` alone, 4 cores | 79 to 84 s (once it passed at all) | 57 to 62 s |
| `demo.test.ts` inside the whole run | 97 to 99 s | 76 s at that size; 109 s after the latest merge added to the demo |
| whole run, 197 files | 202 to 218 s | about 210 s; 311 s now with 240 files |

The cost is one 50-day story: about 322,000 database round trips of about 0.06 ms each and about 31 s of Node CPU, mostly building queries and writing to the socket. Done without testing less: prepared statements for the seed only, events delivered three at a time, and the scheduler finds finished jobs with one query (a change to the product). Tried with no clear gain: a Unix socket, `jit` and `fsync` off, fewer days of safety checks. Left for the lead: 43 days instead of 50 in the test (about 8 s, the thresholds still hold, less history), or `begin` and `set_config` in one round trip (about 5 s, touches how companies are kept apart).

Slowest files at 197: demo 76 s, `deploy/box/install` 24 (real processes, backup and restore), `sync/recovery` 23 (one test waits about 21 s of real time for a venue to notice), `security/public` 18 (hundreds of requests to reach rate limits), `ordering/guest` 16 (56 tests), `cafe-rush` 10 (60 orders), `stock` 10, `guests/two-servers` 10, `demo/venues` 9, `sync/chaos` 9. The order is much the same at 240.

### Staff's own screens as a phone app

`/my`, the clock screen and the payslip read in English, Arabic, Hindi, Urdu, Bengali, Filipino, Malayalam, Nepali and Tamil, chosen per person and kept on the device. Added to a phone's home screen from `/my`, it opens there. A person sees their own papers that run out within 60 days. Clocking by phone with the place check now has a browser journey.

**Machine-made wording, for a person to check:** every file in `apps/web/src/shared/i18n/staff/` (`hi`, `ur`, `bn`, `tl`, `ml`, `ne`, `ta`, about 207 texts each). The pay, deduction and leave words matter most: a wrong one misleads somebody about their money. Holiday names, what a person types, sign-in and alerts stay English or Arabic. The journeys read Hindi and Urdu only.

### Found on the integration branch and fixed here

The app did not start (`implement.public` lost in the practice guard), the demo planned the rota twice, left events undelivered, and guests' pages crashed on the plan guard. The lead has since fixed some of these the same way.

### Proof on the last merged code (`f1a308b1`, stage-4 at `9196f05d`)

| Check | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | pass |
| `pnpm db:types` (fresh database) | no difference |
| `npx vitest run` | 261 files, 2321 tests passed, 295 s |
| `pnpm e2e --trace off` | 197 passed, 11.7 min |

Still not met: `demo.test.ts` is not under 45 s. Translations are machine-made.

One merge earlier (`baca026d`), `e2e/ordering.spec.ts` "a lost answer does not order twice" failed about one run in three: the wanted time stood both above the order and in the phone panel. Stage-4 has since removed the second one.

A local database that ran `2551_upkeep_recover.sql` before it was edited refuses to start. The file is not on `main`, so only working copies are affected: make a new database.

## Extras E28 to E31 and the rota drag fault (2 January 2027)

| What | Proof |
| --- | --- |
| E30: an open swap shows what it would break, overtime, rest and the wage change; anything forbidden needs the manager's accept | `domain/swap.test.ts`, `people.test.ts`, `e2e/people.spec.ts` |
| E29: each person sees how this month's tips and service charge are split and their own part | `people.test.ts`, `e2e/people.spec.ts` |
| E28: a one-minute lesson after an order entered by mistake, or from the manager | `people.test.ts`, `e2e/people.spec.ts` |
| E31: notes between staff, put into the reader's language by the company's model, the original beside it | `notes.test.ts`, `e2e/ai.spec.ts` |
| Rota: a tap on a shift's handle could open the shift, because rows grew before the tap's click arrived | 20 repeats under load: 3 and 1 failures before, none after; `e2e/people.spec.ts` checks that nothing moves |

Not done: a missed upsell brings no lesson by itself (nothing records what was offered); order line notes are not translated (they can hold a guest's name and allergy); the staff-language texts are machine-made and unread by a speaker; no call has reached a real provider.

| Run | Code | Result |
| --- | --- | --- |
| `pnpm test` | `12124f57` | 460 files, 3560 tests passed |
| `pnpm build` | `12124f57`, `066fa21d` | passed |
| `pnpm e2e` (all) | `12124f57` | 382 passed, 2 failed, both in `ordering.spec.ts` |
| ordering, people and AI journeys | `066fa21d` (newest stage-5) | 47 passed, 1 failed: `ordering.spec.ts:946`, whose `/Latte/` now matches the till's "One more Latte" and "One less Latte" too |
| `deploy/test.sh` | `df507a90` | "All good" |

## Second sweep rows 31, 32, 41 and extra E11

| Gap | There already | To build, and built | Proof |
| --- | --- | --- | --- |
| 31: two-way team chat with shift messages | Announcements with read marks; translated notes (E31) | Messages to a day's shift, answers to one person, alerts only for those at work now, each readable in the reader's language | `notes.test.ts`, `domain/on-shift.test.ts`, `e2e/people.spec.ts`, `ai.spec.ts` |
| 32: help from the venue's own procedures, printer and sign-in faults | Help texts per page; device health | Procedures written by managers, searched without a model; guided printer and sign-in checks with the live venue computer state; answers only from the procedures when a model is on | `help.test.ts`, `domain/help.test.ts`, `e2e/people.spec.ts` |
| 41: job posting and applicants | Nothing (staff import only) | Opening with a public link, short form with agreement, list, hire into a staff file, details sealed and deleted after a chosen time | `hiring.test.ts`, `e2e/people.spec.ts` |
| E11: briefing before service (insights did not have it) | Bookings, guest profiles, feedback | "Who is coming today": table, occasion, allergies, regulars, VIP, do-not-serve, last unhappy visit; printable | `reservations.test.ts` "who is coming today", `e2e/people.spec.ts` |

Not done: no post is placed on job sites; the procedure search works in the language the procedures are written in; the printer check reports the venue computer, not each printer's own state; staff-language texts are machine-made; no call has reached a real provider.

| Run | Code | Result |
| --- | --- | --- |
| `pnpm test` | `0215876f` | 3686 passed, 1 failed (`statement-budget`: sending dishes 91 statements, 87 allowed), 1 skipped |
| `pnpm build` | `0215876f` | passed |
| `pnpm e2e` (all) | `0215876f` | 409 passed, 1 failed (`phone-orders.spec.ts:11`) |
| `deploy/test.sh` | `0215876f` | "All good" |
| web, people, reservations, security, plan-list and statement-budget tests | `9e4f23f2` (newest stage-5 merged) | 83 files, 511 tests passed |
| phone-orders, people, AI and every-page journeys | `9e4f23f2` | 29 passed |

The full suite and the deploy test were not run again on `9e4f23f2`.

## Languages and accessibility of the staff's working screens

- The person signed in reads every screen of the staff area in the language they chose: the layout holds it (`useHoldStaffLanguage`), and the header's language button lists all nine. Urdu runs right to left. A text with no translation shows whole in English.
- Every text the staff screens use is in all seven staff languages (2,350 a language), all machine-made. They were found by tracing what every screen of the staff area, the clock and the payslip import.
- A new kitchen ticket, a call from a table and food that is ready are now said aloud to a screen reader (`features/ordering/arrivals.tsx`); before, there was only a sound and a colour.
- The operator's console, Staff texts, lists every staff text with its English, marked "Machine-made" until a speaker's name is recorded against it; a changed text or changed English is marked again. It exports to a sheet.
- `e2e/access.spec.ts`: Hindi and Urdu on the waiter's screens; an order taken, sent and made ready with the keyboard alone; every staff screen without a record to open at twice the text size on a phone, with axe and no sideways scroll.
- Fault found and fixed: with large text, screens whose body scrolls could not be scrolled by keyboard. Their body is now one shared `ScreenBody`.
- Colour: table tiles, kitchen tickets and bar tabs each carry a word or an icon beside the colour (read in the code; no automatic check).

Not done: no screen reader program was run (axe checks names, roles and landmarks); no native speaker has read any staff text; Urdu readers see Arabic names of dishes and areas.
