# Handover

**State of 2 January 2027, 07:15 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | Till, table QR ordering, phone and WhatsApp: on `main` since pull request 5, every check green there too. Printers, nightlife, owner reports, guest pages, security, allergies and ID: pull request 6, corrected at 06:57, its checks wait in the queue |
| 3 Ready to sell | Every branch pushed until 06:35 is joined in `claude/stage-4`: unit, database and 197 browser tests pass (two browser tests and one stock test only after correcting the test itself). The last proof runs: everything once more, recovery under load, installing. Then its pull request. 17 sessions go on building |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stages 0 and 1, till, guest ordering, inbox. Checks green at d849fdb |
| `claude/stage-3`, `claude/stage-3-orders` | The same code: nightlife, insights, guest pages, devices, security, allergies and ID | Pull request 6. Push only to correct it, that starts its checks over |
| `claude/stage-4` | Stage 3 plus everything of the package branches pushed until 06:35. **New work starts from it** | Last proof running. Nothing more is joined until its pull request is open |
| The branches of each package: `audit`, `insights`, `nightlife`, `setup`, `operator`, `installer`, `dishes`, `segments`, `people-rest`, `supply-rest`, `accounts-rest`, `speed`, `security`, `guest-rest`, `ordering-faults`, `guest-money`, `till-faults` (each after `claude/`) | Their next round, each from stage 4 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Waiting for the next round

Pushed by the sessions after stage 4 was frozen, to be joined once its pull request is open:

| Branch | What comes with it |
| --- | --- |
| `audit` | Allergies noted on a booking reach the order, the kitchen and the paper. Guests seated from the waiting list had no order at all: corrected |
| `till-faults` | A closed bill can be opened again with a reason, suggestions at the till, foreign cash |
| `dishes` | Recipe card on the kitchen screen, dishes of a ticket end together, bag check and labels |
| `insights` | Dishes to expect, prep and staff from bookings |
| `nightlife` | Minimum spend follows the bill until it is paid, free drinks after entry credit |
| `guest-rest`, `setup`, `ordering-faults` | Receipt by email; imports and practice mode corrected; deposit on an order |

The database numbers of these branches were given out by the lead. `claude/stage-4` has the list in `apps/api/migrations`.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run. It passed 4 full runs and over 200 repeats since. The cause is not known. If it fails again, the error now says what each server knew.
- Money faults found by the second audit are corrected in `claude/stage-4`. Until that is on `main`: pull request 6 still has the minimum spend that is charged early and not taken back; `main` still takes the card for a company bill over AED 10,000 before the address is known, and says a refund in the office returned the money when it did not.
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
