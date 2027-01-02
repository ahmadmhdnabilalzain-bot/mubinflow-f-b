# Handover

**State of 2 January 2027, 03:52 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | Till, table QR ordering, phone and WhatsApp: joined in `claude/stage-2`, next pull request. Printers and delivery apps in their last steps. Nightlife and owner reports being built |
| 3 Ready to sell | Being built, one session for each brief in `docs/build` |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | |
| `claude/stage-2` | `main` with till, guest ordering and inbox. Everything below starts from it | Next pull request |
| `claude/devices` | Printers, drawer, card terminal, screens, bridge | Being joined with the till |
| `claude/delivery` | Delivery apps, payout checks, own drivers | Last checks |
| `claude/ordering-faults` | Allergies kept when tables move, kitchen and till faults of the audit. **Merge first** | Being built |
| `claude/guest-money` | Gift cards in the books, passes, deposits, forgotten passwords | Being built |
| `claude/guest-rest` | Guest pages: logo, pay only, receipts by message, and faults of the audit | Being built |
| `claude/insights` | Owner's home page, reports, alerts | Being built |
| `claude/nightlife` | Bars, lounges, nightclubs | Being built |
| `claude/segments` | Hotels, catering, bakery, central kitchen | Being built |
| `claude/setup` | Setup wizard, imports, practise mode | Being built |
| `claude/operator` | The seller's own console | Being built |
| `claude/installer` | Windows installer, backups, health | Being built |
| `claude/dishes` | Dish library | Being built |
| `claude/people-rest`, `claude/supply-rest`, `claude/accounts-rest` | What was open in staff, stock and suppliers, tax and accounts | Being built |
| `claude/speed`, `claude/security` | Load test and security review with fixes | Being built |

Each leaves its report in `docs/build/reports`. Order: the faults people could be harmed by, then devices, delivery, security, and the rest as they finish. Each is merged into `claude/stage-2`, tested there as a whole, and goes to `main` by pull request. A merged migration is never edited again.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run. It passed 4 full runs and over 200 repeats since. The cause is not known. If it fails again, the error now says what each server knew.
- Until `claude/ordering-faults` is merged: moving or merging tables drops the table's allergies, and orders placed days ahead do not reach the kitchen screen.
- Per module: the section "Open" in `docs/modules/<module>.md`.
- Never tried against the real service: payment companies, WhatsApp, SMS, phone systems, e-invoice provider, delivery apps, real printers.

## Needed from the owner of the project

- GitHub: make the repository private. It is public, anyone can read the code (Settings, General, Danger Zone).
- GitHub: make `main` the default branch (Settings, General). It is `claude/kind-shannon-vncupp` now.
- Pictures for the dish library: allow `upload.wikimedia.org`, `commons.wikimedia.org` and `api.openverse.org` for this project.
- Test accounts: Ziina, Stripe, WhatsApp Business at Meta, an SMS provider. Choice of an accredited e-invoice provider.
- Which phone systems the first customers use. Partner applications at the delivery apps.
- A place to host, in the UAE by default. A tax agent, a labour adviser and a lawyer for the points in `docs/PLAN.md` section 3.
