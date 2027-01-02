# Public page

One address per branch, `/v/<name>`, for the Instagram page, Google and print. A guest first chooses dine in, delivery or pick-up.

## How it works

- A choice shows only where the venue offers it (online booking on, online shop with pick-up or delivery) and the page does not hide it.
- Dine in goes to `/book/<branch>` (reservations), delivery and pick-up to the shop at `/order/<branch>?way=`. The page books and sells nothing itself.
- No sign-up to look or choose. The browser remembers name and mobile (`entities/guest-visit`): `useGuestDetails()` to fill in a form, `rememberBooking(branchId, manageToken, details)` after a booking made here.
- Each source has its own link (`?from=instagram|google|print`). Steps are counted without anything about the visitor.
- Edited in the cloud (`publicpage.manage`), also for a branch with its own server: the name in the address is claimed across all companies.
- Alcohol and shisha are left off the shop's menu by the server (`ordering/application/guest/menu.ts`).

- A shared link shows the venue's name, words and picture: the server writes them into the page's head (`domain/head.ts`).
- Waiting list, tickets, gift cards, private events and leftovers show where that module says its own page is open (no switches of the page's own). Booking times are the reservation sittings. Up to six pictures; the venue orders the parts.
- A booking made after arriving on the page counts as `booked` for that link.
- On the venue's own web address (Settings, Guest ordering), `/` opens the public page once one is published.

## Search engines

- One address per page and language: `/v/<name>` (English) and `/v/<name>?lang=ar`. The app follows `?lang=`.
- `venueStructuredData` writes the venue out as a schema.org `Restaurant` from what the page shows: menu with prices (the online shop's, so no alcohol or shisha, and only where orders are offered), sittings, closed and special dates (only where tables can be booked), booking and order links, address, and the phone if the page shows it.
- `/sitemap.xml` lists every published page in both languages; `/robots.txt` points to it. Both are served by the module (`siteRoutes`).
- The menu is the one of the moment the page is read: a breakfast menu is not listed in the evening.

## The guest's account (module `guestaccount`)

- `/me/<name>`: sign in with name, mobile and a code; no password. One account per venue company, apart from the staff's sign-in. Only the cloud holds it.
- Shows bookings (each with its own page), receipts and points of all branches; changes name and language; signs out here or everywhere.
- Codes: 10 minutes, 5 tries, used once, 3 an hour to a number, 60 an hour per branch. Where nothing can send a code, the page says the number cannot be proved and shows only what this browser made.
- A guest says their allergies there with the consent words staff use; tables, shop and the host's briefing read them from the profile (the first part of extra E3).
- Signed in, `/book` has the allergies ticked and the shop carries them on the order and leaves those dishes off (`POST /my-at/<branch>`). The menu counts what each recipe holds as it is today (`recipeMarks`), so the filter does too.
- A guest downloads their data and deletes it; deletion is the same erasure staff use (bookings lose the person, invoices stay), refused while a booking is coming or money is left.
- Taking a number off the guest's profile ends every sign-in proved with it.
- A booking with a number nobody proved joins no profile (reservations). Whoever later proves the number sees it listed, and deleting their data clears it; it still joins none.

## Open

- E3: warnings before a code (an unproved number shows nothing).
- Account: birthday, preferences, addresses, passes and gift cards, e-mail sign-in.
- The sitemap and the structured data use the system's address, the canonical link the venue's own once proved.
