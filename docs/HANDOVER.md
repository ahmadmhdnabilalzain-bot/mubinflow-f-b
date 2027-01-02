# Handover

**State of 2 January 2027, 08:15 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | On `main` since pull request 6 (07:38 UTC): till, table QR ordering, phone and WhatsApp, printers, nightlife, owner reports, guest pages, security, allergies and ID |
| 3 Ready to sell | Pull request 7 (`claude/stage-4`). Green there: types, install test, printer program for Windows. Running: unit and browser tests. **Red: the Windows installer**, first run ever: it installs, then the server does not answer. The installer session looks for the cause. The next round is joined in `claude/stage-5` |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stages 0 to 2, at dfe15128. Browser, install and type checks green there, unit tests running |
| `claude/stage-3`, `claude/stage-3-orders` | Merged with pull request 6 | Finished |
| `claude/stage-4` | Setup, plans, venue server, all venue types, dish library, faults of audits 1 and 2 | Pull request 7. Push only to correct it, that starts its checks over |
| `claude/stage-5` | Stage 4 plus the next round of everybody. **New work starts from it** | At 510c5419: 235 of 237 browser tests, the 2 failures were in the tests and are corrected; 7 unit failures corrected since. Full unit run on 16121bba going on |
| The branches of each package: `audit`, `insights`, `nightlife`, `setup`, `operator`, `installer`, `dishes`, `segments`, `people-rest`, `supply-rest`, `accounts-rest`, `speed`, `security`, `guest-rest`, `ordering-faults`, `guest-money`, `till-faults` (each after `claude/`) | Their next round, each from stage 5 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Joining the next round

Each session merges `claude/stage-5` into its own branch, settles clashes there and runs everything. The lead joins only branches that fit without a clash. Waiting for that: `insights`, `accounts-rest`, `guest-rest`, `dishes`, `people-rest`, `audit`.

People-rest settles two things built twice: the delivery permit of a driver (its version with the legal date stays) and two kinds of offers under one file name.

Faults of the third audit (35, `build/reports/audit-3.md` on `claude/audit`) are handed out to the sessions; the sessions correct them on their branches. They are in pull request 7 too. The worst: a cashier can pay a bill from a hotel package without a manager; a drink token can make a bottle free; drink credit is lost when no wristband number is typed.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run. It passed 4 full runs and over 200 repeats since. The cause is not known. If it fails again, the error now says what each server knew.
- Money faults found by the second audit are corrected in `claude/stage-4`. Until that is on `main`, `main` charges the minimum spend early and does not take it back, takes the card for a company bill over AED 10,000 before the address is known, and says a refund in the office returned the money when it did not.
- Restoring a cloud server while venues keep sending: no records were lost in the repeats, the failing test did not wait long enough. The gap that was left, when the step after restoring is forgotten, is closed in `claude/stage-4` (migration 2552).
- `inbox/two-servers.test.ts` failed once on GitHub: a booking confirmation showed as waiting after it had been sent. It did not happen again in about 50 reconnects here, so the cause is not proven. The search found a real fault beside it: a record written in the same instant that an older version of it arrives was overwritten. Corrected with a test (migration 0008). The inbox test now looks for a second send and says what each server knew.
- A use case that holds a database connection must never ask for a second one (`platform/db.ts`). Tests refuse it since 06:00; seven places did it, and could have stopped a busy server.
- Per module: the section "Open" in `docs/modules/<module>.md`.
- Never tried against the real service: payment companies, WhatsApp, SMS, phone systems, e-invoice provider, delivery apps, real printers.

## Needed from the owner of the project

- GitHub: make the repository private. It is public, anyone can read the code (Settings, General, Danger Zone).
- GitHub: make `main` the default branch (Settings, General). It is `claude/kind-shannon-vncupp` now.
- Pictures for the dish library: allow `upload.wikimedia.org`, `commons.wikimedia.org` and `api.openverse.org` for this project.
- Test accounts: Ziina, Stripe, WhatsApp Business at Meta, an SMS provider. Choice of an accredited e-invoice provider.
- Which phone systems the first customers use. Partner applications at the delivery apps.
- A place to host, in the UAE by default. A tax agent, a labour adviser and a lawyer for the points in `docs/PLAN.md` section 3.
