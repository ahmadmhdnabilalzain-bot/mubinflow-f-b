# Handover

**State of 2 January 2027, 16:15 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

## Where things stand

| Stage | State |
| --- | --- |
| 0 Foundation | On `main` |
| 1 Core | On `main` since pull request 4 |
| 2 Front line | On `main` since pull request 6 (07:38 UTC): till, table QR ordering, phone and WhatsApp, printers, nightlife, owner reports, guest pages, security, allergies and ID |
| 3 Ready to sell | **On `main`** since 09:49 (pull request 7), round 4 at 10:57 (pull request 9), two urgent corrections alone at 11:45 and 11:58 (pull requests 10 and 11). Round 5 is frozen and being checked: 253 of 298 checklist points done, 44 partly, 1 missing |
| 4 Look | After every function is proven: theme, components, pictures, every screen again |
| 5 Pilot | Needs a venue, a hosting place and the accounts listed below |

What is there and what is missing, point by point: [CHECKLIST.md](CHECKLIST.md). Faults found by the audit: [build/reports/audit.md](build/reports/audit.md).

Nothing is hosted anywhere yet. No customer uses the system.

## Branches

| Branch | What it holds | State |
| --- | --- | --- |
| `main` | Always what may be deployed | Stages 0 to 3, round 4, urgent corrections, at 5945cd80. Every check green on it |
| `claude/stage-3`, `claude/stage-3-orders` | Merged with pull request 6 | Finished |
| `claude/stage-4` | Setup, plans, venue server, all venue types, dish library, faults of audits 1 and 2 | Merged with pull request 7. Finished |
| `claude/round-4` | Merged with pull request 9 | Finished |
| `claude/urgent`, `claude/urgent-guest` | Gift card payment numbers, subscription and approval corrections; nothing ordered or booked twice after a lost answer | Merged with pull requests 10 and 11. Finished |
| `claude/round-5` | The next release, pull request 12, not merged. 8955f914 passed 427 of 427 browser journeys and 3725 of 3726 unit tests (the one is corrected). Audit's gate (`docs/build/reports/gate-round-5.md` on `claude/audit`) and security said stop. In since: 26, 39, 44, 256, 262, security's three, pay-venue's two | Waits for 255 (supply-rest, not pushed yet), 257, 258, 263 (venue-booking), 259, 260 (till-faults). Fixes come as single commits or as patches in `docs/build/release-patches/` of a session's branch; the lead applies them in worktree `winfix`. Then freeze, checks, audit, security, pay-venue's random evenings, merge |
| `claude/stage-5` | The round after the release: law rules with the alcohol licence, menu patterns, guest sign-in, waiting list, private events, leftovers, profit tonight, outside accountant, team chat and hiring, courier choice, Google reviews. **New work starts from it** | Everything pushed until 16:10 is joined. Full run on it next |
| The branches of each package: `audit`, `insights`, `nightlife`, `setup`, `operator`, `installer`, `dishes`, `segments`, `people-rest`, `supply-rest`, `accounts-rest`, `speed`, `security`, `guest-rest`, `ordering-faults`, `guest-money`, `till-faults`, `pay-online`, `pay-venue`, `venue-booking` (each after `claude/`) | Their next round, each from stage 5 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Joining the next round

Each session merges `claude/stage-5` into its own branch, settles clashes there and runs everything. The lead joins only branches that fit. Nothing waits.

Every open row of `docs/CHECKLIST.md` that does not wait for somebody outside belongs to exactly one session:

| Session | Rows |
|---|---|
| ordering-faults | Allergen and diet filter done. Now: suggestions from what is bought together, review after paying, E6, E21, E7, E4 |
| till-faults | **For the release:** 259, 260. Then the pay screen that opens scrolled, 264, 265, its queue |
| dishes | Joined. Goes on with menu patterns |
| pay-online | Done: card scheme, what a branch may change, page and QR per brand. Next: search data of the public page |
| pay-venue | Done: splitting at the table. Now: gaps of `docs/research/06-second-sweep.md` about taking money and self-service |
| people-rest | Staff screens in six more languages, accessibility (3260-3269) |
| operator | Done: connections, delivery window. Now: Google reviews; then phone assistant, E39 |
| setup | Demo venues of every kind, guided tour, set-up walked with a clock (3240-3249) |
| insights | Lost-sales report pushed but not good yet, not joined. Then E26 |
| supply-rest | Done for the release: 32, 35, 36, 39. Then E15 to E19 |
| segments | Joined. Now the rows still "Partly" in `law-check.md` except money, gap 4, E33, E32, E34 (3300-3319) |
| nightlife | Release fault done. Now valet E10, then E36 to E38 |
| installer | Update without a stop, monthly restore drill, dead-server guide, status page (3250-3259) |
| accounts-rest | Joined: E22, outside accountant. Now the tax rows of `law-check.md`, E14 (3290-3299) |
| guest-money | Release fault 256 done. Money-days with order ahead and minimum spend; then bring a friend, E12, E13 |
| guest-rest | Joined: own data download and deletion, link preview, own domain. Now E3, one allergy card |
| venue-booking | **For the release:** 257, 258, 263 (money back by itself when the venue cancels). Joined: E1, E2, E8, E9, leftovers, private events |
| speed | Venue offline p95: pay 956 ms, guest order 1001 ms; target 400. Tracing one payment |
| audit | Playing what was not played: two tills on one bill, venue offline, gift cards. Then the last gate |
| security | Its three release faults are in. Now limits against made-up numbers; then the last gate |

### Queue: the extras (`docs/EXTRAS.md`), given out as each session finishes its row above

| Session | Extras, in this order |
| --- | --- |
| guest-rest | Public link and guest account (now), then E3 |
| venue-booking | Waiting list from the phone, set menu or cake with the booking, E1, E2, E9, E8 |
| ordering-faults | Allergy and diet filter, learning suggestions, feedback request, E6, E21, E7, E4, E5 |
| supply-rest | Menu follows the stock (now), E15, E16, E17, E18, E19 |
| accounts-rest | E23, E35, E27 |
| insights | E22, E25, E11, E26 |
| people-rest | E30, E29, E28, E31 |
| segments | Calories from recipes, healthy-menu rule, kitchen camera notices, event form, E33, E32, E34, E14 |
| nightlife | Online tickets, valet (E10), E36, E37, E38 |
| guest-money | Wallet cards, bring a friend, E12, E13 |
| installer | E20 |
| operator | Google reviews, phone assistant, E39 |
| setup | Own AI assistant on the data (MCP), E40 |
| pay-online | Card schemes and payout check, E24 |
| pay-venue | Card by tap on the waiter's phone |

Gaps against competitors (`docs/research/06-second-sweep.md`) stand before the extras.

## Rules agreed with the owner of the project

- Done means tested, proven and merged to `main` with every check green. The lead session may open and merge pull requests for that.
- A venue must keep working without a connection. First customers are all venue types. Counter: a Windows touch PC or what is there.
- Guests order from the table code without waiting for staff. Acceptance by staff is an option, off except where an ID check is needed.
- Bookings by phone and WhatsApp are part of the system.
- Every venue brings its own accounts: payment company, WhatsApp number, delivery apps. The guest's money goes straight to the venue's own merchant account; MubinFlow never holds it. Every payment company that UAE restaurants use must be offered, paying online above all, also by a QR for one bill.
- No picture is drawn by code. Pictures come from an image model (fal.ai, Nano Banana), a real photo or the venue's own upload.
- **Visuals are a phase of their own, last**, once the lead has confirmed that every function is built and proven: one theme, at the standard of Apple or Stripe. Today's look is a placeholder. Until then sessions correct only real faults of a screen (cut text, overflow, wrong words) and do no restyling.
- Sub-sessions run on Sonnet 5.6, at most 20. The lead checks them every ten minutes and updates this file every hour.

## Known and open

- `stock/two-servers.test.ts`, "moves stock from the cloud kitchen to the venue and back", failed once in a full run. It passed 4 full runs and over 200 repeats since. The cause is not known. If it fails again, the error now says what each server knew.
- Money faults found by the second audit are corrected on `main`.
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
