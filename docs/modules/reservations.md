# Floor and reservations

**Floor** (`modules/floor`): areas, tables, waiter sections and the QR card of each table.
**Reservations** (`modules/reservations`): bookings by phone, online and by walk-in, the waiting list, the host's day, booking rules and the report.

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

- `infrastructure/guests.ts` is to call `findOrCreateGuest` of the guests module.
- A fee without a deposit cannot be collected: no card is held. Staff are told.
- A fee stays when staff cancel late; to waive it, give the fee's invoice back.
- A real connection to Reserve with Google or a booking site (see above), telling a partner of changes made by staff, private events with quotations, a forecast of booking value, covers per waiter section.
- Dragging tables on a real tablet and scanning a printed card with a phone were not tried.

## Reserve with Google

Google takes bookings only through approved partners (Actions Center). It is declared in `infrastructure/booking-sites.ts` and shown on the booking channels screen, with nothing to fill in. Nothing was built for it: the maker of the system has to be approved first.
