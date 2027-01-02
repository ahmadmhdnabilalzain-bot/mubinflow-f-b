# Handover

**State of 2 January 2027, 03:20 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | Menu, tables and bookings, guests, staff, sync with a venue's own server, installing: on `main`. Orders, kitchen, stock, suppliers, tax, accounts, food safety: finished, in their last checks, not on `main` yet |
| 2 Front line | Phone and WhatsApp finished and reviewed. Till, table QR ordering, printers, delivery apps being finished. Nightlife and owner reports starting |
| 3 Ready to sell | Starting: one session for each file in `docs/build` |
| 4 Pilot | Needs a venue, a hosting place and the accounts listed below |

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | Next step |
| --- | --- | --- |
| `main` | Always what may be deployed | |
| `claude/kind-shannon-vncupp` | Stage 1 complete, working together | Last checks, then pull request 4 |
| `claude/till` | Till, payments, shifts | Last test run, then merge |
| `claude/guest-ordering` | Ordering and paying by table code, shop, kiosk | Last test run, then merge after the till |
| `claude/inbox` | Phone calls, WhatsApp, shared inbox | Reviewed. Merge after guest ordering, and plug `sendSignInCode` into `setGuestCodeSender` |
| `claude/devices` | Printers, drawer, card terminal, screens, bridge | Being built |
| `claude/delivery` | Delivery apps, payout checks, own drivers | Being built |

Merge in this order, one pull request at a time, each after all tests on the merged code. A merged migration is never edited again.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run and passed 28 times alone. Cause being looked for. No pull request before it is found.
- Per module: the section "Open" in `docs/modules/<module>.md`.
- Never tried against the real service: payment companies, WhatsApp, SMS, phone systems, e-invoice provider, delivery apps, real printers.

## Needed from the owner of the project

- GitHub: make `main` the default branch (Settings, General). It is `claude/kind-shannon-vncupp` now.
- Pictures for the dish library: allow `upload.wikimedia.org`, `commons.wikimedia.org` and `api.openverse.org` for this project.
- Test accounts: Ziina, Stripe, WhatsApp Business at Meta, an SMS provider. Choice of an accredited e-invoice provider.
- Which phone systems the first customers use. Partner applications at the delivery apps.
- A place to host, in the UAE by default. A tax agent, a labour adviser and a lawyer for the points in `docs/PLAN.md` section 3.
