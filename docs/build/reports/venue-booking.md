# Report: booking on the venue's own layout

Branch `claude/venue-booking`, migrations 3100 to 3104.

## What is done

| Part | Result |
| --- | --- |
| 1 Layout | Room size, walls, windows, doors, bar, stage, pool, stairs, toilets, plants, a drawing to trace, starting shapes; move, turn, resize, copy, snap, undo by mouse, finger and keyboard. Data plus one drawing component |
| 2 Pictures | Venue, area and table, sorted, words in both languages, view from the table, consent for people. A port for made pictures, private until approved, marked as an illustration |
| 3 Booking | Calendar, times, the plan or a list, filters, "any table", hold while deciding, two guests never get one table (also with a venue server offline) |
| 4 Money | Rules by table, area, day, time, party, event night: minimum, deposit, all ahead, nothing. Comes off the bill; what is missing is charged by the nightlife code |
| 5 Afterwards | Table, pictures, map, calendar file, move by the rules; staff move with a message; host day and booking sites respect it |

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
| Guest's own account | guest-rest has pushed no port; the booking takes name, mobile and e-mail |
| Picking a table by WhatsApp or a booking site | They get the best free table |
| Restyle | The look is the visual phase's |
| Real photos, real payment, real tablet and phone | Nothing of these was tried |

Legal points for an expert: the age questions (21 for bars and clubs, 18 for shisha areas) and VAT on a kept fee.
