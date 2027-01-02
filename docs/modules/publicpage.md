# Public page

One address per branch, `/v/<name>`, for the Instagram page, Google and print. A guest first chooses dine in, delivery or pick-up.

## How it works

- A choice shows only where the venue offers it (online booking on, online shop with pick-up or delivery) and the page does not hide it.
- Dine in goes to `/book/<branch>` (reservations), delivery and pick-up to the shop at `/order/<branch>?way=`. The page books and sells nothing itself.
- No sign-up to look or choose. The browser remembers name and mobile (`entities/guest-visit`): `useGuestDetails()` to fill in a form, `rememberBooking(branchId, manageToken, details)` after a booking made here.
- Each source has its own link (`?from=instagram|google|print`). Steps are counted without anything about the visitor.
- Edited in the cloud (`publicpage.manage`), also for a branch with its own server: the name in the address is claimed across all companies.
- Alcohol and shisha are left off the shop's menu by the server (`ordering/application/guest/menu.ts`).

## Open

- The guest's own account: sign-in by code, their details, past bookings and orders, download and deletion.
- Own web address opening this page, link preview and search data, opening hours, pictures beyond the cover, order of the parts.
- Gift cards, tickets, waiting list and event requests on the page.
- `booked` is not counted yet: the booking page has to report it.
