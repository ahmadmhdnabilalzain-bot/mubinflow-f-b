# Floor and reservations

**Floor** (`modules/floor`): areas, tables, waiter sections and the QR card of each table.
**Reservations** (`modules/reservations`): bookings by phone, online and by walk-in, the waiting list, the host's day, booking rules and the report.

## Something extra while booking

A venue that takes food ordered ahead picks up to 12 menu items (a set menu, a cake, a bottle) to offer on the booking page. The choice is kept on the guest's phone and opens, already filled, as the order-ahead card of the booking: size, time, the refund rule and payment happen there, so there is one way to pay and one set of checks (allergies, age, minimum spend, refunds). A booking with a deposit pays the table first; the choice waits in the same browser tab. Nothing chosen this way is reserved until it is paid. An item the chosen table or hour does not serve is left out and said so.

## Needs told once (E48)

A booking carries `needs` (step-free, quiet corner, prayer room) and the high chair count, on the guest's page and in the staff dialogs. Table choice answers them where it can: step-free is a table with the feature "accessible", quiet a table in an area marked quiet; the quiet corner is given up first, and the party is booked in any case. When no step-free table is left, whoever manages bookings is told (`reservations.needs_table`). Step-free tables are given to others only after tables of the same size. The prayer room is offered where the booking rules say where it is. "Told once": the browser remembers, and a signed-in guest gets what their last booking on their profile said (an unproven number has no profile). Booking sites and WhatsApp bookings do not carry needs.

## Offering a better table

Off until switched on (settings, bookings, beside choosing a table). A guest who takes a table without a view is told of one free table that has the view feature and whose price rule asks a higher minimum spend: the smallest step up, shown once below the plan. Nothing changes unless the guest takes it.

## Telling guests a table came free

Off until switched on. Under the times, the booking page lists the full ones; a guest picks one and leaves name and mobile (three requests a day per number). When a booking is cancelled or marked no-show, everyone waiting for a time of that day that can now be booked gets a message (`table_free`, WhatsApp template of that name) with a link that opens the booking page on that day, time and party. Nothing is held: the first to finish booking, and pay where the rules ask, has it. Each request is told once. A table freed by a lapsed hold or by shortening a booking does not send messages, and WhatsApp has never been tried with Meta (the template must be approved there).

## Occasions

In the booking rules the venue writes, per occasion (birthday, anniversary, business, other), what staff get ready, one task a line. Guests are offered the occasions that have tasks; booking one notifies the staff, and the booking on the host screen shows the tasks with ticks. Cake, flowers or a bottle that are paid ahead are menu items under "offered while booking"; music and decoration have no price of their own unless the venue makes a menu item for them.

## Seated by mistake

Seating or receiving a booking of another business day is refused (`not_today`) until staff say they mean it. While nothing was ordered, "Not seated after all" (on the booking, or on the empty order of the table) closes the order and puts the booking back; a walk-in is dropped. Once a dish is on the order it is refused.

## Food paid ahead, and a party brought back

A booking marked no-show or cancelled gives its paid food up: the kitchen drops it and stock hears whether it was cooked. "Bring back" on the same business day sends the same lines to the kitchen again on new tickets; stock is taken once, and what was already thrown away stays written down as waste. On a later day, or when the kitchen cannot take it, the money goes back by itself and staff get a notice.

## While the venue's server cannot be reached

Only for a branch with its own server, and only for arrivals in the next 24 hours. When the cloud has not heard from that server for `cutOffMinutes` (10), an online booking is taken as a **request** (`whenCutOff: request`, the default): the table is held, `confirm_by` is `answerMinutes` (15) ahead, nothing is paid or ordered yet and no confirmation is sent. The guest's page says by when, gives the venue's phone and asks again by itself; staff get a notice and confirm or decline on the host screen (the cloud answers, `only: 'cloud'`). Unanswered, it is declined at that time by the cloud's schedule, the guest is told as of a cancellation and the page offers other times and the waiting list. When the line comes back first, the venue's own server confirms every request that still has a table and declines the rest. A venue may choose to confirm as always (`whenCutOff: confirm`); those bookings, and requests staff confirmed during the outage, are marked `blind` on the host screen.

Open: the decline message is the ordinary cancellation message; a request's guest gets no message when it is first taken.

## Joining the queue from a phone

Off until the venue switches it on (settings, bookings). The settings page then shows a code for the door (`/book/<branch>/wait`); the public page links to it while the queue is open: from half an hour before the first arrival to the last, on the venue's own hours. A guest gives name, mobile, party size and allergies, and watches how many parties are before them on the booking page until the host presses "ready". Leaving is free. One place per number and day; somebody else's place is never handed to whoever types their number. Over 60 waiting, the phone is told to ask the host. Nothing is sent by message: the guest's page asks again every 15 seconds, and the host's existing "table ready" message still works.

## How it works

- One change to the bookings of a branch at a time: every use case takes `lockBook` first. So two people cannot both take the last table.
- `domain/availability.ts` decides everything about times and tables, without the database: sittings, length of stay, pace, which tables fit, the wait to quote.
- A table counts as taken by bookings, by seated parties, and by open orders. Orders are learnt from `ordering.*` events into `reservations.occupancy`.
- A time before the closing hour belongs to the night before, as everywhere else.
- Guests book at `/book/<branch>` and change or cancel through their own link, `manageLink(ctx, id)`. The secret of the link is stored with the booking.
- The printed card of a table opens `/t/<code>`. The code is random and can be replaced. `tableByQrToken` says which table it is.
- A guest pays the deposit on their own booking page (the link the confirmation carries; staff can copy it from the booking). It comes onto their bill as a deposit. A branch with its own server: the cloud opens the payment page, the venue writes the money down.
- The rule a guest agreed to is kept on the booking (`deposit_terms`). On a no-show or a late cancellation the fee is kept from the deposit with a tax invoice, the rest goes back (online money by itself, other money by a person, who is told).
- Messages are not sent here. The inbox sends them when it hears `reservations.*` events.

## Picking a table on the venue's plan

- `/book/<branch>`: party, a calendar of the days that still have room, times, then the room as the venue drew it (`docs/modules/floor.md`) with each table free, taken, too small or by phone, and the same tables as a list. "Any table" stays. Nothing about another booking reaches the page.
- A picked table is held (`reservations.hold`) for the venue's minutes. A hold ends by its own time: nothing has to run. One page holds one table set; a branch holds at most a third of its tables (at least 3), so that a stranger cannot close the room.
- A party too large for one table gets it together with the free tables that push against it.
- The guest moves to another table or time on their own page, by the same rules. Staff move them with a few words that appear on the guest's page (`venueNote`); the guest gets the usual "booking changed" message.
- `application/plan.ts` is the only place that decides what a guest may pick.

## What a booking costs

- `BookingRules.spend`: the first rule that fits by area, table, weekday, time, party size and event night. Minimum spend, deposit, everything ahead, or nothing; per table or per guest; a fee kept on a late cancellation or no-show, never more than was paid. A matching rule replaces the party-size deposit rules.
- A table with a VIP price on a published night asks that price.
- What is paid is a deposit like any other: it comes off the bill, its VAT and return are the deposit code's.
- A booking made on the page that must be paid lets the table go after `holdMinutes` (`pay_by`). The cloud cancels it, because online money arrives there; money arriving afterwards goes back by itself. Staff bookings never run out.
- The minimum is held by the nightlife record (`holdToMinimum`), so the order screen shows what is missing, and charging it or letting it go is the same code as for VIP tables. A comp does not count.
- Age: bars, lounges and nightclubs serving alcohol ask `doorAge` (21), and so does an event night; smoking areas of shisha venues ask 18 (`docs/research/02`, A2 and S1). The guest ticks it; the door still checks.

## Ordering ahead

- Off until the venue switches it on (booking rules) and online payment is connected. A booked guest orders from their own page once the table itself is paid.
- It is a paid-first guest order (`ordering/application/ahead.ts`) with the moment it is wanted: the kitchen hears of it once paid, and holds it until the usual notice, or longer for a dish that takes longer. The booking's allergy is on it; a later correction is written on it and the kitchen is warned.
- Timing knows the kitchen: while it is full or the venue has said it is busy, the notice is longer and only `busyPerQuarter` orders fit a quarter of an hour (the online shop's settings).
- The ticket says the guest's name and table. The order does not stand open on the table: it is paid, and so closed.
- What was paid counts towards the minimum spend (`ahead_fils`). The guest may move the time within an hour; a moved booking moves its food.
- Set menus with one choice per step can be chosen. Others are ordered at the table.
- Alcohol and shisha: only with the venue's yes (`aheadAlcohol`, `aheadShisha`, both off), a licence in date for the hour, a licensed or smoking table, and the age confirmed. They are paid, but their tickets wait until the host records the ID on the booking; that goes into the compliance log. Other age-limited things are ordered at the table.
- Refunds: none once paid, unless the venue set "free until N hours before". The guest ticks the rule and it is kept on the booking. When the venue cancels ("our doing or excused"), or within the rule, the invoice is credited and online money goes back by itself (`reservations.refund_ahead`). "We cannot serve these" on the booking credits those dishes at once. Food not yet started is taken off the kitchen.

## Booking channels

A booking site or search partner books over `modules/reservations/application/channels.ts`. Each connection belongs to one branch and has its own address and secret (Settings, Booking rules, Booking sites). The partner sends `POST <address>/<operation>` with a JSON body and two headers: `x-mf-timestamp` (seconds since 1970, within 5 minutes of ours) and `x-mf-signature`: `sha256=` followed by the HMAC-SHA256, in hex, with the secret, of `timestamp.operation.body`.

| Operation | Body | Answer |
| --- | --- | --- |
| `availability` | `date`, `partySize` | `times`: `time` and `at` of each free time |
| `book` | `ref` (the partner's own), `date`, `time`, `partySize`, `name`, `phone`, `language?`, `notes?`, `allergies?` | `ref`, `status`, `date`, `time`, `at`, `partySize`, `manageUrl` |
| `change` | `ref`, `date`, `time`, `partySize`, `allergies?` | the booking |
| `cancel` | `ref` | the booking |
| `status` | `ref` | the booking |

- `allergies` is a list of the system's allergen names. Words about an allergy in `notes` are not read by the system: the staff are told to ask and add it.
- The same `ref` sent to `book` again answers with the booking it made before, and never books a second table.
- A channel gets only what the booking page would offer: online booking switched on, party sizes, notice, days ahead, free tables, a few bookings per phone number.
- A change follows the guest's own rules. A cancellation is always taken while the booking stands; a late one costs a fee where the deposit rule says so.
- `manageUrl` is the guest's own page. A deposit is paid there; a partner cannot take it.
- Errors are the system's own: 401 signature, 404 unknown channel, operation or booking, 409 no table or too late, 400 unreadable.
- Only the cloud answers. The practice channel does not exist on a live system.

### Reserve with Google and other named services

**No real service is connected, and none was tried.** Google's documentation host could not be reached from the build machine, so nothing here follows its interface. Search summaries only say it calls the venue's "booking server" over HTTPS with its own methods (`/v3/BatchAvailabilityLookup`, `CreateBooking`, `UpdateBooking` and others) and a user name and password. That is not this signed interface: a second adapter has to translate it onto the same use cases. With a partner account, check:

- who may be a partner (Google admits booking providers, not single restaurants, as far as we know);
- the exact methods, fields and error answers, and how it signs in;
- how it names a venue (matching by name and address) and the data feeds it wants ahead of time;
- what it does with deposits, cancellations and no-shows, and what it must be told when staff change a booking: **nothing is sent to a partner today**, it has to ask with `status`.

## Allergies on a booking

A booking carries the allergens somebody in the party must not eat, set by staff (booking, walk-in, waiting list, edit) or by the guest on the booking page. When the party is seated they go onto the order with the booking's note (`reservations.arrived`), and from there to the ticket on screen and paper. Written after the party sat down, they follow (`reservations.noted`). Nothing written on the order is ever taken away by this; taking an allergy off the booking leaves the table's order as it is.

- A WhatsApp booking in which the guest wrote about an allergy keeps their words as the note and asks a person to look. No allergen is guessed from free text, so it warns nobody by itself: a person picks it on the booking.
- Somebody practising who seats a party gets a practice order. The booking itself is real.
- A party seated from the waiting list, or given a table only after it arrived, now gets its order too.

## On the restaurant's own website

Settings, Booking rules gives an `<iframe>` of `/book/<branch>`. Only that address may be framed by another site (`app.ts`); a guest's private link and every other page may not. A deposit opens in a new tab.

## With a server in the venue

- Links and QR cards carry `services.guestUrl()`: the address of the cloud, which guests can reach from anywhere.
- The booking page always works in the cloud. While the venue is offline, both sides can give away the same table. When the booking arrives, the server in charge of the branch moves it to another table (`settleArrival`). If none is left, the booking stays, marked as over capacity, and the host gets an urgent notice.
- The cloud sends reminders. It notes them in `reservations.reminder` and not on the booking, which the venue may be changing at the same moment.

## Open

- The guest's account is guest-rest's: `/book` uses `entities/guest-visit` to fill in and remember.
- Booking partners and WhatsApp cannot pick a table; they get the best free one and no age question.
- A party seated from the VIP screen instead of the host screen keeps its booking as "booked".

- `infrastructure/guests.ts` is to call `findOrCreateGuest` of the guests module.
- A fee without a deposit cannot be collected: no card is held. Staff are told.
- A fee stays when staff cancel late; to waive it, give the fee's invoice back.
- A real connection to Reserve with Google or a booking site (see above), telling a partner of changes made by staff, private events with quotations, a forecast of booking value, covers per waiter section.
- Dragging tables on a real tablet and scanning a printed card with a phone were not tried.

## Reserve with Google

Google takes bookings only through approved partners (Actions Center). It is declared in `infrastructure/booking-sites.ts` and shown on the booking channels screen, with nothing to fill in. Nothing was built for it: the maker of the system has to be approved first.

## Numbers nobody has proven

An online booking asks for a code sent to the mobile when the venue's rule says so (never, when a night fills fast,
always) and after three bookings without one from one address in a day. A booking without a code joins no guest
profile. When the party is here, a number with no profile gets one; a number somebody already holds stays off the
booking until staff add that guest, so that nobody is offered another person's passes, credit or points.
