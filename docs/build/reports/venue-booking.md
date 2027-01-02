# Report: booking on the venue's own layout

Branch `claude/venue-booking`, migrations 3100 to 3106.

## What is done

| Part | Result |
| --- | --- |
| 1 Layout | Room size, walls, windows, doors, bar, stage, pool, stairs, toilets, plants, a drawing to trace, starting shapes; move, turn, resize, copy, snap, undo by mouse, finger and keyboard. Data plus one drawing component |
| 2 Pictures | Venue, area and table, sorted, words in both languages, view from the table, consent for people. A port for made pictures, private until approved, marked as an illustration |
| 3 Booking | Calendar, times, the plan or a list, filters, "any table", hold while deciding, two guests never get one table (also with a venue server offline) |
| 4 Money | Rules by table, area, day, time, party, event night: minimum, deposit, all ahead, nothing. Comes off the bill; what is missing is charged by the nightlife code |
| 5 Afterwards | Table, pictures, map, calendar file, move by the rules; staff move with a message; host day and booking sites respect it |

## Proof (2 January 2027, code at bdd7ec54 unless said)

| Check | Result |
| --- | --- |
| `pnpm fix`, `typecheck`, `db:types`, `build` | Clean |
| `pnpm test` | Last full run, before the last two merges of stage-5: 3,388 passed, 8 failed, all Arabic wording of other branches that stage-5 corrected afterwards |
| `pnpm build && pnpm e2e` | Last full run, same code: 335 of 339. The 4 failures passed after merging stage-5, or were stage-5's and passed after the next merge |
| On bdd7ec54 | identity and venue-booking journeys, 19 of 19. The whole suite was not run again |
| `bash deploy/test.sh` | All good |
| Races | 6 holds and 6 bookings of one table at once: one wins. A venue server offline: two guests end at two tables |

### After order-ahead

| Check | Code | Result |
| --- | --- | --- |
| `pnpm fix`, `typecheck`, `build` | f89df3b2 | Clean |
| `pnpm test` | f89df3b2 | 459 files, 3,554 tests passed |
| `pnpm e2e`, whole suite | f454b45e, one merge of stage-5 earlier | 363 of 364. The one was a payment-link journey that still typed a date; stage-5 had already corrected it |
| pay-links, venue-booking, reservations journeys | f89df3b2 | 20 of 20. The whole suite was not run again |
| `bash deploy/test.sh` | bdd7ec54, before order-ahead and migration 3105 | All good. Not run again |

### After the rest of order-ahead (c2339132)

Typecheck and build clean. Unit and database tests: 3,624 passed, 2 failed, 1 skipped. Browser: 389 of 393. `deploy/test.sh`: all good, with migrations up to 3106. After merging the next stage-5 the 4 browser and 2 unit failures all passed (67 of 67 journeys of those files and mine; 41 of 41).

### With guest-rest's hooks (3792772e, then 80512131)

Unit and database tests on 3792772e: 3,694 passed, 1 failed (statement budget of sending dishes, 91 of 87; corrected on stage-5). On 80512131, after merging it: that test and the reservations tests pass (98). Browser journeys of devices, ordering, segments and venue booking: 67 of 67 before the last merge. The whole browser suite and the install test were last run on c2339132.

## Audit of the guest's page (lead, 2 January)

Done with a failing test first: money paid stays visible after a move; cancelling says what is kept and what comes back; the guest sees and corrects the allergy and the staff are told. Booking and order-ahead are one thing: see below.

## Owner's wishes added while building

Done: name and mobile only; each table says seats, inside or outside, smoking, free and minimum spend; WhatsApp is only a button. Asked guest-rest to agree one booking path: no answer yet.

## Order ahead (migrations 3105, 3106)

The guest orders from the booking page, accepts the refund rule, pays online and says when; the kitchen holds it until then; the paid amount counts towards the minimum spend; the allergy is on it. Money goes back by itself when the venue cancels or cannot serve. Set menus; shisha and alcohol with the venue's yes, licence, table, age and an ID check at the table before they are made; the ready time respects a busy kitchen.

Missing: noticing by itself that a dish has run out (staff say it), asking for a review after the visit, the order standing open on the table, set menus with several choices in one step.

For a lawyer: alcohol paid ahead. For a tax agent: the tax invoice is issued when the guest pays ahead, and the refund is a credit note.

**Not built:** waiting list from the guest's phone, set menu, cake or bottle while booking, E1, E2, E9, E8.

## Decisions the lead should know

- A booking made on the page that has to be paid under a price rule is cancelled by the cloud when unpaid. The old party-size deposit rules never run out, as before.
- A guest's booking never creates menu dishes: the "minimum spend top-up" dish is made when staff save a rule with a minimum.
- `modules/nightlife/module.ts` and `modules/reservations/module.ts` now hold the module definitions, so that using a function of either from `index.ts` starts nothing (this broke on an import circle).
- One phone or page can hold one table; a branch holds at most a third of its tables at once.
- The guest's page no longer has a date field: it has a calendar. `e2e/reservations.spec.ts` and `stale-choices.spec.ts` tap a day instead.

## Not done

| What | Why |
| --- | --- |
| Made pictures of the room | No image model is connected. `platform/ai` has keys, limits and cost but no picture call; nothing was built beside it |
| Guest's own account | guest-rest owns it. `/book` fills in name and mobile it remembers and tells it about each booking (`entities/guest-visit`) |
| Picking a table by WhatsApp or a booking site | They get the best free table |
| Restyle | The look is the visual phase's |
| Real photos, real payment, real tablet and phone | Nothing of these was tried |

Legal points for an expert: the age questions (21 for bars and clubs, 18 for shisha areas) and VAT on a kept fee.
