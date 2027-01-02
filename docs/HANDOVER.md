# Handover

**State of 2 January 2027, 09:10 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | On `main` since pull request 6 (07:38 UTC): till, table QR ordering, phone and WhatsApp, printers, nightlife, owner reports, guest pages, security, allergies and ID |
| 3 Ready to sell | Pull request 7 (`claude/stage-4`), head 00f45969. Everything green there except **the Windows installer**. Being corrected on `claude/windows-fix` (draft pull request 8, never to be merged by itself: its commits go into 7). Found and corrected so far: port 80 taken by another program, and the package left out the texts and the dish library. The next round is joined in `claude/stage-5` |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stages 0 to 2, at dfe15128. Every check green |
| `claude/stage-3`, `claude/stage-3-orders` | Merged with pull request 6 | Finished |
| `claude/stage-4` | Setup, plans, venue server, all venue types, dish library, faults of audits 1 and 2 | Pull request 7. Push only to correct it, that starts its checks over |
| `claude/stage-5` | Stage 4 plus the next round of everybody. **New work starts from it** | At 752784a6: 2,616 of 2,620 unit and database tests and 254 of 256 browser tests; the 6 failures are corrected. Full run on f326be52 going on |
| `claude/windows-fix` | Stage 4 plus the corrections of the Windows installer | Draft pull request 8 |
| The branches of each package: `audit`, `insights`, `nightlife`, `setup`, `operator`, `installer`, `dishes`, `segments`, `people-rest`, `supply-rest`, `accounts-rest`, `speed`, `security`, `guest-rest`, `ordering-faults`, `guest-money`, `till-faults` (each after `claude/`) | Their next round, each from stage 5 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Joining the next round

Each session merges `claude/stage-5` into its own branch, settles clashes there and runs everything. The lead joins only branches that fit. Only `people-rest` is still to come (19 files clash; the session is settling them).

Every open row of `docs/CHECKLIST.md` that does not wait for somebody outside belongs to exactly one session:

| Session | Rows |
|---|---|
| ordering-faults | 7.7.1, 7.7.2, 7.7.4, 7.7.9, 7.7.10, 7.7.13, 7.9.3, 7.9.4, 7.9.6 |
| till-faults | audit 3 faults 9, 10, 11, 25, 26; 7.3.1, 7.3.7, 7.3.11, 7.3.13 |
| dishes | 7.4.2, 7.4.7, 7.15.6, 7.15.12, 7.20.1 |
| people-rest | the rest of 7.4, 7.20.2, 7.20.5 |
| operator | 7.18.6, 7.24.5, 7.24.13, 7.24.14, 7.25.6 |
| setup | 7.14.9, 7.14.14, 7.23.9, 7.25.3; the first hour of an owner, in Arabic on a phone |
| insights | 7.1.17, 7.9.7, 7.18.10 |
| supply-rest | 7.14.10, 7.14.11, 7.16.9, 7.16.10 |
| segments | 7.11.7, 7.17.8, 7.22.7 |
| nightlife | 7.12.13, 7.20.9 |
| installer | 7.23.1 (Safari), 7.24.16, 7.24.1, 7.24.10 |
| accounts-rest | audit 3 faults 12, 31, 32, 33; VAT boxes 2 and 15 |
| guest-money | audit 3 faults 17, 28, 35 |
| security, speed, audit, guest-rest | review, load, a month of use, what is left of 7.8 and 7.11 |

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
