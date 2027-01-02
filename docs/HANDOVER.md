# Handover

**State of 2 January 2027, 18:20 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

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
| `claude/round-5` | The next release, pull request 12, not merged. Frozen at **e09a0a2a**: every fault the gates named is in, lastly 270, 278 (offers and split parts) and 279 (second return of a deposit). 1682 tests of the changed parts pass on it; 50 more random evenings passed on 2ba0c666; security said go on bc9198af | Running: full run in worktree `lead-base`. Then container test, audit and security on the last commit, every check green, merge |
| `claude/stage-5` | The round after the release. **New work starts from it** | Joined until 18:15: all older sessions, x-texts, x-stock, x-decisions, x-team. Guards: 362 passed, 1 failed (plan list, corrected after). No full run since b3e7fd11 (3935 passed, 1 failed; 493 browser journeys passed, 9 failed, most corrected since, six page walks still to be run alone). Does not hold round 5's last commits yet: venue-booking prepares that merge |
| The branches of each package: `audit`, `insights`, `nightlife`, `setup`, `operator`, `installer`, `dishes`, `segments`, `people-rest`, `supply-rest`, `accounts-rest`, `speed`, `security`, `guest-rest`, `ordering-faults`, `guest-money`, `till-faults`, `pay-online`, `pay-venue`, `venue-booking` (each after `claude/`) | Their next round, each from stage 5 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Joining the next round

Each session merges `claude/stage-5` into its own branch, settles clashes there and runs everything. The lead joins only branches that fit. Nothing waits.

Every open row of `docs/CHECKLIST.md` that does not wait for somebody outside belongs to exactly one session:

| Session | Rows |
|---|---|
| ordering-faults | Mistakes and returns book (E60) joined. Now review after paying, E6, E21, E7, E4 |
| till-faults | **Played-day faults first:** double taps make two bills or orders, offline cash and send are silent and lost on reload, paid bills still shown as to pay, drawer and refund screens. Then 264, 265 |
| dishes | What the product owner's 13 menus need: reported as built. Then library prices and costs |
| pay-online | Treat a friend (E51) and E82 joined. Now office round (E53) |
| pay-venue | Played-day faults: day report counts floats twice, deposits counted twice or offered to the wrong guest, tips on refunded bills. Then E45, E99, E98 |
| people-rest | Staff languages joined (machine-made, a native speaker must read them). Going on with its queue (3260-3269) |
| operator | Joined: courier choice. Now camera link, contests (3280-3289) |
| setup | Menu import that drops rows, its gate |
| insights | 273, 276 joined. Now Home: app commission, cash over, late tickets that never clear; then reviews x-decisions |
| supply-rest | Release faults done. Now "Changed in two places" in words with a choice (274), random weeks for stock (1364-1369) |
| segments | E89, E91; bakery faults of the played day |
| nightlife | Random nights, 266 joined. Now double tab with one card hold, then E95, E96, E97 (3440-3449) |
| installer | Update without a stop, monthly restore drill, dead-server guide, status page (3250-3259) |
| accounts-rest | E14 and tax rows joined, next ones running (3290-3299) |
| guest-money | Delivery-app faults of the played day (3450-3459), then E12, E13 |
| guest-rest | Page weight joined (81 KB). Now a plus button on every dish, fee sentence in the basket, refund on the guest's page |
| venue-booking | Merge of round 5 into stage 5, 272, bookings of another day seated today |
| speed | Venue offline p95: pay 240 ms, guest order 246, add lines 182 (target 400). Now 30 branches, small box, slow line, 3 years of data |
| audit | Last gate on e09a0a2a |
| security | Last look at e09a0a2a |
| x-guest | E41, E50, E48, E44, E42, E47, E52, E54, E43 (3370-3379) |
| x-regulars | E57, E56, E59, E58, E55 (3380-3389) |
| x-kitchen | E49, E63, E61, E46, E62, E64 (3390-3399) |
| x-stock | E65, E66, E69, E68, E67 (3400-3409) |
| x-team | E73, E70, E72, E71, E75, E94 (3410-3419) |
| x-decisions | E77, E88, E78, E80, E79, E81, E84, E83 (3420-3429) |
| x-business | E90, E93, E86, E87, E85 (3430-3439) |
| x-play | Seven kinds of venue played by hand: about 50 faults, given to their owners; list in `docs/build/reports/play.md` on its branch |
| x-texts | Reads and improves every English and Arabic text, module by module |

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

The list of own extras is one hundred since 17:05 (E41 to E100 are given out: nine more sessions since 17:48, brief in `docs/build/extras-brief.md`; E95 to E97 nightlife, E51, E53, E82 pay-online, E45, E98, E99 pay-venue, E74, E92, E100 operator).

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
