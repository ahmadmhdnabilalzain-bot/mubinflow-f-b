# Handover

**State of 2 January 2027, 05:20 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | Till, table QR ordering, phone and WhatsApp: on `main` since pull request 5. Printers, nightlife, owner reports, guest pages, security, allergies and ID: pull request 6, checks waiting |
| 3 Ready to sell | First and second rounds joined in `claude/stage-4`, being tested as a whole. 17 sessions go on building |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stages 0 and 1, till, guest ordering, inbox |
| `claude/stage-3`, `claude/stage-3-orders` | The same code: nightlife, insights, guest pages, devices, security, allergies and ID | Pull request 6. Push only to correct it, that starts its checks over |
| `claude/stage-4` | Stage 3 plus setup, segments, staff, suppliers, delivery, dish library, installer, operator, second round of insights. **New work starts from it** | Full tests running, then its own pull request |
| `claude/guest-money` | Gift cards in the books, passes, deposits, forgotten passwords | Joins stage 4 next |
| `claude/accounts-rest` | VAT return from supplier bills, equipment, commission VAT | Joins stage 4 next |
| `claude/security`, `claude/speed` | Review of stage 4; two years of data and a full restaurant under load | Being built, join stage 4 |
| `claude/till-faults` | Till faults of the second audit | New |
| `claude/audit` | Whole days played through the product: `docs/build/reports/audit-2.md` | Five days played |
| The branches of each package | Their next round, each from stage 4 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run. It passed 4 full runs and over 200 repeats since. The cause is not known. If it fails again, the error now says what each server knew.
- Money faults found by the second audit, each given to the session named there, none on `main` except where said: a minimum spend charged early is not taken back when the table orders more (in pull request 6), a corrected catering invoice is asked for again, a refunded hotel package is credited to the room, a company bill over AED 10,000 takes the card before the address is known (on `main`), a refund in the office says the money was returned when it was not (on `main`).
- To be settled before `claude/stage-4` goes to `main`: whether records can be lost when a cloud server is restored while venues keep sending (installer session).
- Per module: the section "Open" in `docs/modules/<module>.md`.
- Never tried against the real service: payment companies, WhatsApp, SMS, phone systems, e-invoice provider, delivery apps, real printers.

## Needed from the owner of the project

- GitHub: make the repository private. It is public, anyone can read the code (Settings, General, Danger Zone).
- GitHub: make `main` the default branch (Settings, General). It is `claude/kind-shannon-vncupp` now.
- Pictures for the dish library: allow `upload.wikimedia.org`, `commons.wikimedia.org` and `api.openverse.org` for this project.
- Test accounts: Ziina, Stripe, WhatsApp Business at Meta, an SMS provider. Choice of an accredited e-invoice provider.
- Which phone systems the first customers use. Partner applications at the delivery apps.
- A place to host, in the UAE by default. A tax agent, a labour adviser and a lawyer for the points in `docs/PLAN.md` section 3.
