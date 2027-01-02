# Handover

**State of 2 January 2027, 04:10 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | Till, table QR ordering, phone and WhatsApp: pull request 5, checks running. Printers, nightlife, owner reports and the second round of guest pages: joined in `claude/stage-3`. Delivery apps: last checks |
| 3 Ready to sell | Being built, one session for each brief in `docs/build` |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stage 1. All checks green |
| `claude/stage-2` | Till, guest ordering, inbox | Pull request 5. Do not push to it, that starts its checks over |
| `claude/stage-3` | `claude/stage-2` plus nightlife, insights, guest-rest, devices. **Everything below starts from it** | Next pull request |
| `claude/ordering-faults` | Allergies kept when tables move, kitchen and till faults, stock of part cancellations. **Merge first** | Allergy faults pushed, rest being built |
| `claude/security` | 20 weaknesses fixed | Waits for a change: the limit on online orders must not turn real guests away |
| `claude/supply-rest` | Supplier orders by message, bill from a photo, audit faults C1 to C5 | Waits for the alert the moment an ingredient falls below its level |
| `claude/segments` | Hotels, catering, bakery, central kitchen | Built, joining `claude/stage-3`, last checks |
| `claude/delivery` | Delivery apps, payout checks, own drivers | Same |
| `claude/guest-money` | Gift cards in the books, passes, deposits, forgotten passwords | Being built |
| `claude/accounts-rest`, `claude/people-rest` | What was open in tax and accounts, and in staff | Last steps |
| `claude/operator`, `claude/dishes` | The seller's own console, the dish library | Last steps |
| `claude/installer` | Windows installer, backups, health, https inside a venue | Being built |
| `claude/setup` | Setup wizard, imports, practise mode | Being built |
| `claude/speed` | Load test and what it finds | Being built |
| `claude/insights`, `claude/nightlife`, `claude/guest-rest`, `claude/devices` | Second round: alerts on the phone; bottle packages and floor plan; phone and WhatsApp orders; bridge installer | Being built |

Each leaves its report in `docs/build/reports`. Order: the faults people could be harmed by, then devices, delivery, security, and the rest as they finish. Each is merged into `claude/stage-3`, tested there as a whole, and goes to `main` by pull request. A merged migration is never edited again.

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
