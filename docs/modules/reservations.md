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
- Messages are not sent here. The inbox sends them when it hears `reservations.*` events.

## With a server in the venue

- Links and QR cards carry `services.guestUrl()`: the address of the cloud, which guests can reach from anywhere.
- The booking page always works in the cloud. While the venue is offline, both sides can give away the same table. When the booking arrives, the server in charge of the branch moves it to another table (`settleArrival`). If none is left, the booking stays, marked as over capacity, and the host gets an urgent notice.
- The cloud sends reminders. It notes them in `reservations.reminder` and not on the booking, which the venue may be changing at the same moment.

## Open

- Ordering at `/t/<code>` comes with the guest ordering package. Do not hand out cards before that.
- `infrastructure/guests.ts` is to call `findOrCreateGuest` of the guests module.
- Taking deposits and no-show fees: the amounts are worked out and stored, payments come with the till package.
- Booking channels such as Reserve with Google, private events with quotations, a forecast of booking value, covers per waiter section.
- Dragging tables on a real tablet and scanning a printed card with a phone were not tried.
