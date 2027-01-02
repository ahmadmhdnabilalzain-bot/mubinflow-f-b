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
