# Handover

**State of 2 January 2027, 20:00 UTC.** Updated every hour by the lead session. Whoever takes over starts here, then reads `CLAUDE.md` and `docs/PLAN.md`.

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
| `claude/round-5` | The next release, pull request 12, not merged. At **c024ce17**: every fault the gates named is corrected. Full run on e09a0a2a: 3771 tests and 440 of 440 browser journeys passed; after the last correction (96962569) 1000 tests of the changed parts and the install test passed. Audit says go. On 96962569 GitHub ran two growing tests into their time limits, with no wrong result: tests now run in three parts there and those two have more time | GitHub’s checks on c024ce17 are running: 6 green, none red at 19:58. Then merge |
| `claude/stage-5` | The round after the release. **New work starts from it** | At 8d92adc87: every session’s finished work until 19:55 and round 5’s commits are in. Types and lint clean. The full run on it is going in worktree `lead-base`, so nothing is proven for this commit yet. Seen red by sessions on earlier commits: Arabic journeys that look for old words (x-texts), set meal and milk filter on the guest menu (dishes), profit tonight on 2 January (insights) |
| The branches of the 29 sessions (each after `claude/`, names in the table below) | Their next round, each from stage 5 | Being built |

Each leaves its report in `docs/build/reports`. A merged migration is never edited again.

## Joining the next round

Each session merges `claude/stage-5` into its own branch, settles clashes there and runs everything. The lead joins only branches that fit. Nothing waits.

Every open row of `docs/CHECKLIST.md` that does not wait for somebody outside belongs to exactly one session:

| Session | Now |
|---|---|
| ordering-faults | Review after paying, E6, E21, E7, E4; then service charge on table-code orders, split to the fil (378), numbers of split bills (382) |
| till-faults | 319 to 321, 320 card give-back, 360 offline save; then 264, 265 |
| dishes | The 13 menus after joining, guest menu signs (Mojito), "not served yet" at the till, sub-groups, third menu language, library costs |
| pay-online | E82, E51, E53, payment links joined. Now renewals with a payment link (7.12.13) |
| pay-venue | E45 joined. Now E99, E98 |
| people-rest | Plays a month of staff and pay by hand |
| operator | E100, E92, E74 joined. Now E76, then a month as the seller |
| setup | 372, 373, offline card limit joined. Now the closing hour (369), then three kinds of venue from sign-up |
| insights | Profit tonight on 2 January, Home faults, review of x-decisions |
| supply-rest | 274 and random weeks joined. Now a day in the store room by hand |
| segments | E89, E91 joined; 307, 308 wait for its full run. Now plays the inspector |
| nightlife | E95, E96, E97 joined. Its full run is going |
| installer | Update without a stop, restore drill, replacement, status page joined. Going on (3250-3259) |
| accounts-rest | Tax rows (3290-3299) |
| guest-money | Delivery-app faults and the order’s own deposit (303) joined. Its full run, then E12, E13 |
| guest-rest | Fee sentence, sizes, refunds joined. Page 84 KB of 88 |
| venue-booking | 315, 349 joined |
| speed | One processor carries about 15 to 18 branches at 400 ms. Measuring 30 branches on two |
| audit | Checks the corrected play faults, `docs/build/reports/play-check.md` |
| security | Everything a stranger or guest can reach without signing in |
| x-guest | All but E43 joined |
| x-regulars | All five joined. Now plays a regular’s life from sign-up to return |
| x-kitchen | E62 joined. Now E64, then 379, 380, 381 |
| x-stock | All five joined. Now the rows of stock still partly done, and a faster demo test |
| x-team | All six joined. Now seven people on seven devices in one evening |
| x-decisions | All eight joined. Now driver faults 374 to 377 and the sample menu that is not published |
| x-business | All five joined. Its full run is going |
| x-play | Faults 300 to 383 in `docs/build/reports/play.md`, replayed on c18e7652f. Next replay after the full run |
| x-texts | Corrects the journeys that look for old words, then goes on reading |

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
- Sub-sessions run on Sonnet 5.6, as many as are useful (29 now). The lead checks them every ten minutes and updates this file every hour.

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
