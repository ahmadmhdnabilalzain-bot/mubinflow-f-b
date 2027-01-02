# Report: guest ordering, the rest (`guest-rest`)

## 1. Branch and last commit

`claude/guest-rest`, with `claude/stage-2` merged. The code that was checked is commit `c8d7335`; the only commit after it adds this report.

## 2. What a user can now do

- Guest pages, receipts and table cards carry the logo and colour of the brand on sale. A colour too pale to read is darkened. The shop can have a picture across the top.
- An area can be "pay only": guests see and pay their bill by code and order with the waiter.
- Pick-up, delivery and kiosk can each ask to be paid first. The kitchen sees nothing until the money is there. An unpaid order is given up after 20 minutes; money that arrives later is kept as a payment in doubt.
- A guest can have the receipt sent to their mobile by WhatsApp or text message, where the venue connected one.
- After the food, guests give stars and a word. It lands in the guests' feedback; 2 stars or less alert the manager.
- A recognised guest sees their usual order and favourites and repeats it with one tap. Allergies are checked again.
- "Kitchen busy" on the tables screen gives longer times and fewer online orders per quarter of an hour.
- From the audit: D1 (false "VAT is added"), D6 (send button without service charge and fee), C8 (always the first brand), E5 (no logo on table cards). Each has a test seen failing first, except D1, whose test was written after the first fix and then seen failing against the old rule.

## 3. Proof

On `c8d7335`:

```
pnpm lint        Checked 997 files in 488ms. No fixes applied.
pnpm typecheck   passed
pnpm db:types    no diff
vitest run       Test Files  89 passed (89)
                      Tests  829 passed (829)
pnpm build       ✓ built in 743ms
pnpm e2e         84 passed (5.0m)
deploy/test.sh   All good
pnpm audit --prod --audit-level high   1 low, 1 moderate, none high
```

**GitHub CI has not run on this branch**: it runs on `main` and on pull requests, and this session opens none. The lines above are its four jobs run here.

Pictures of the kiosk, pay sheet, receipt, calls banner, shop and table cards were looked at, mostly in Arabic on phone or tablet and some on desktop. Not every page was seen in every language and size. Four faults seen there are fixed. To take them again: `MF_LOOK=<folder> pnpm e2e guest-rest.spec.ts`.

## 4. Not done

- **Never tried against the real service**: WhatsApp, text messages, payment companies. WhatsApp needs a template named `receipt` approved by Meta to reach somebody who has not written in the last 24 hours.
- Receipt by email (checklist 7.7.6): the inbox has no email sender.
- The page that stops offers has no logo or colour: it is not to say which links exist.
- Messages from the inbox still name the first brand.
- One guest can rate once from the table page and once more from the receipt.
- The kiosk says "pay at the counter first" after the order is placed, not before.
- The rest of 7.7 and 7.8 that was not on this list (rotating table code, own domain, map zones, WhatsApp ordering, phone orders with address history) is as it was.

## 5. Changes outside ordering, and new exports

- `core`: `contrast(a, b)`, `brandColours(hex)`, `brandStyle(hex)`.
- `contracts`: `GuestBrand` in shared fields; `brand` on the booking venue and join page; inbox text kind `receipt`.
- `payments`: `closeOpenPayments(ctx, checkId): Promise<'free' | 'busy'>`, `onlinePaymentsOn(ctx)`.
- `guests`: `addFeedback` exported, takes an optional `invoiceId`; join page returns the brand.
- `reservations`: the public venue returns the brand.
- `inbox`: `canMessageGuests(ctx)`, `sendReceiptLink(ctx, { phone, link, language, key })`, plugged in through ordering's new `setGuestReceiptSender(services, sender)`.
- Web: `BrandArea` in `shared/ui`; the join, rate and booking pages; `print/table-cards` (floor).
- Demo restaurant: a brand colour. Test fixture: `kioskVisitor`.
- Migrations 2152 to 2155. No new dependencies. No event shape changed.

## 6. For the lead to decide or pass on

- Decisions taken, change them if wrong: "per channel" means pick-up, delivery and kiosk; paying first replaces staff acceptance; dishes that need an ID check cannot be prepaid; the hold is 20 minutes; online and kiosk orders are rated once handed out, or after an hour in the kitchen.
- An unpaid order can no longer be split, merged or have lines moved.
- `docs/CHECKLIST.md` (7.7.1, 7.7.3, 7.7.6) is out of date after this merge.
- Audit A1 (a pre-order more than 18 hours ahead vanishes from the kitchen screen) also affects the online shop. I left it, as kitchen faults are with `claude/ordering-faults`.

# Second round, on claude/stage-3

Asked for by the lead: seven items. Six were done then; receipt by email followed once the shared sender was joined (see the end).

## What a user can now do

- Take a phone order beside the menu: pick-up or delivery, the area and its fee, past addresses, the promised time, the usual, and a pay link by message. With "cook only once paid" nothing is made before the money. The caller pays at `/bill/<link>`, also where the branch has its own server.
- A guest who writes "order" on WhatsApp gets a shop link that knows them; "the same again" reads the last order back and places it on a yes. Anything about allergies goes to staff.
- Delivery areas by distance from the branch or drawn around it, checked against the position the guest's phone gives. Named areas stay.
- A restaurant's own web address for shop and booking page, working once it is proved theirs and points here. The bundled web server then fetches the certificate.
- One rating per visit; the kiosk says before ordering that payment is at the counter.
- The rows of 7.7 and 7.8 in `docs/CHECKLIST.md` are current (two more are done).

## Proof

Checks on commit `5540317`:

```
pnpm lint        Checked 1181 files in 600ms. No fixes applied.
pnpm typecheck   passed
pnpm db:types    no diff
vitest run       Test Files  116 passed (116)
                      Tests  1039 passed (1039)
pnpm build       ✓ built in 756ms
pnpm e2e         99 passed (6.3m)
deploy/test.sh   All good   (on an image built after the .dockerignore fix below)
```

GitHub CI has not run on this branch.

## Not done

- Never tried against a real service: Meta (WhatsApp ordering), SMS, payment companies, a real domain and certificate. No map company: the owner draws on a plain grid and no address is looked up.
- Links the system sends (receipts, bills) use the system's address, not the restaurant's own.
- A branch with its own server answers "the same again" with the shop link only.
- The WhatsApp template `payment_link` needs Meta's approval, as `receipt` does.

## Changes outside ordering

- `core`: `geo.ts` (`distanceKm`, `toKm`, `fromKm`, `covers`, `areaAt`, `hasShape`).
- `inbox`: `sendGuestLink` replaces `sendReceiptLink`, `canMessageGuests(ctx, kind)`, text `payment_link`, setting `chatOrdering`, `application/order-chat.ts`.
- `payments`: `onlinePayment` also answers `checkId`.
- `app.ts`: a restaurant's own address sends `/`, `/menu` and `/book` to its pages.
- `deploy`: `Caddyfile` (certificates on demand), `compose.yaml` mounts it, `test.sh` copies it.
- `.dockerignore`: lets in `apps/bridge/package.json`. **Without it the product image does not build on `claude/stage-3`, and `claude/stage-4` has the same line missing.**
- Ordering exports for inbox: `shopLink`, `lastOrder`, `previewOrder`, `orderAgain`, `setGuestLinkSender`; also `setMapService`, `setDomainProbe`, `ownAddressPage`.
- Migration 2156. No new dependencies. No event shape changed.

## After joining stage-4 (2 January 2027)

**Fault of the second audit, fixed.** An item whose price staff type in (entry, minimum spend top-up) is no longer on any guest menu, and an order that names one is refused. Items sold by weight keep "ask our staff". Test: `ordering/guest.test.ts`, "is never offered an item whose price staff type in".

**Two faults met while joining, fixed.** The practise guard dropped `implement.public`, so the API did not start on stage-4. A pre-order showed its wanted time twice on the order screen (the phone panel repeated the header).

**Receipt by email, done.** With an email account connected, a guest can have the receipt link emailed from its page, in English or Arabic; 3 sendings per receipt, phone and email together. The request waits sealed in `ordering.receipt_email` (migration 2157), so one taken on a venue server is sent by the server that holds the account; address and link are cleared once tried. Tests: `test/receipt-by-email.test.ts`, the last case of `ordering/two-servers.test.ts`, both journeys of `e2e/guest-rest.spec.ts`. No real email service was tried.

**Failures met on stage-4 earlier tonight** (API not starting, unlisted link key, plan lists, public pages crashing, and others) are fixed on stage-4 as of `1da2071b`.

## Proof

On the latest merge of `claude/stage-4` (`1da2071b`):

```
pnpm lint        Checked 1862 files. No fixes applied.
pnpm typecheck   passed
vitest run       Test Files  254 passed (254)
                      Tests  2283 passed (2283)
pnpm build       passed
pnpm e2e         195 passed (11.2m)
```

The browser run was made before the last change, which only puts two export lines in order; the rest ran after it. The install test in containers was not run again, and GitHub CI has not run on this branch. Nothing is merged to `main`.

# Third round: the branded app and booking channels

## What a user can now do

- **Install a venue's guest pages as its app** (7.8.7): its own name, colour and icons, opening on the shop, with the booking page and loyalty sign-up inside. Without a connection it shows the menu last seen, dated, and offers nothing that orders or sends. A guest who proved their number can ask for offers as notifications; they are ordinary campaigns (channel "Offers in the app"), inside the same consent, hours and weekly most.
- **Connect a booking site** (7.11.6): availability, book, change, cancel and status over signed calls; the same reference books once; the site's name shows on the booking and in the report; a practice channel that does not exist on a live system.

## Proof

After merging `claude/stage-4` at `73bc8a60`:

```
pnpm lint        Checked 1903 files. No fixes applied.
pnpm typecheck   passed
vitest run       Test Files  265 passed (265)
                      Tests  2341 passed (2341)
pnpm build       passed
pnpm e2e         200 passed (11.3m)
deploy/test.sh   All good
```

The browser run and the container test were made before the last change, which adds two missing error texts; the unit run found them and passed after. GitHub CI has not run on this branch and nothing is on `main`.

## Not done, and not to be claimed

- No real booking service is connected or tried. Google's documentation could not be reached, so nothing follows its interface; `docs/modules/reservations.md` lists what to check with a partner account. Partners are not told when staff change a booking.
- The app and its notifications were not tried on a real phone or push service. No page shows a guest their points. App stores: not built; what it needs is in `docs/modules/ordering.md`.

## Changes outside ordering

- `guests`: marketing channel `app`, `app_subscription`, `app-offers.ts`, `joinPath` (migration 2158).
- `reservations`: channels (migration 1553), `bookingPagePath`, raw route listed in the security test.
- `platform/notices/send.ts`: `sendPush`. The push test helpers moved to `apps/api/test/push-fixture.ts`.

# Fourth round: third audit and the "partly" rows of 7.8 and 7.11

- Audit 3: **13** the bill adds up on phone, receipt, printed bill, bill window and pay screen; **21** the call card folds on a phone and stays closed (the allergy on it is the audit session's change); **5** sunbeds and day passes are off guest menus.
- Booking partners name allergies; words about one in their notes go to staff.
- The lead's stale-answer fault: times and beach places of the day before cannot be tapped (`e2e/stale-choices.spec.ts` fails without the fix).
- Rows: 7.8.6 and 7.11.1 are done. The other rows of 7.8 and 7.11 say what each still waits for; **7.11.7** (private events for every venue) is open on a decision: it changes which paid plan includes events, which is the owner's call. **7.11.9** (prep from bookings) waits for nothing outside and is open.
- Migrations: none new of mine beyond those listed; `2159` was too early for an inbox table and was dropped in favour of the audit session's `2201`.

## Proof

On `claude/guest-rest` with `claude/stage-5` 752784a6 joined:

```
pnpm lint        Checked 2154 files. No fixes applied.
pnpm typecheck   passed
vitest run       Test Files  1 failed | 324 passed (325)
                      Tests  4 failed | 2618 passed (2622)
pnpm build       passed
pnpm e2e         260 passed (13.7m)
deploy/test.sh   All good
```

The 4 failures are `features/help/texts.test.ts`: the page `pos/take-over`, from stage-5, has no help text. This branch adds no page. Not green, then, until that is written. GitHub CI has not run here and nothing is on `main`.

## The three tests that failed once in a while (2 January 2027)

**Did sync lose or reorder anything?** No sign of it. In every failure that was read, both servers ended with the same, right figures, or did so once the wait was long enough. The causes:

1. **Stock, transfers: the test was impatient.** `settled()` only asked whether the venue had something left to send. A delivery booked by a venue handler that had not run yet was missing from the starting stock a test read (10 kg instead of 30 kg).
2. **Inbox, and slow first steps in channels: the same.** Right after connecting, a venue has a few hundred first-copy events queued. On the tests' standing clock they run in random order, so a test's own event could wait behind all of them.
3. **Channels, "closes the store": a small fault in the product.** The cloud stamped a venue's `lastSeenAt` when it answered a pull, which can be after waiting for other writing. A request from before the outage then made the venue look just heard. It is stamped on arrival now.

**Fixes.** `settled()` waits for event work on both servers, for what the venue has to send and for the venue to have what the cloud holds for it. `connect()` ends with it, with 40 s because that is the first copy's work. `pull` takes the time when the request arrives. The inbox setup no longer has its own 40 s limit, which was shorter than the usual 60 s.

**Proof with one delay put in on purpose, old code against new** (the delay was removed afterwards):

| Delay                                                         | Old code           | New code   |
| ------------------------------------------------------------- | ------------------ | ---------- |
| Venue books a delivery 3 s late (stock)                       | fails 3 of 3       | passes 3/3 |
| Pull still being answered at the outage, then 1.5 s (channels) | fails 3 of 3       | passes 3/3 |
| Each first-copy event takes 150 ms (inbox)                    | fails 4 of 4       | passes 4/4 |

Regression tests: `apps/api/test/two-servers.test.ts` (3, all fail with the old `settled()`) and `sync/heard.test.ts` (the pull case fails by the 120 s the clock was moved).

**Loops** of the three files together:

| Load                                                  | Before                                | After       |
| ----------------------------------------------------- | ------------------------------------- | ----------- |
| 3 at once and 4 busy processes on 4 cores             | 120 of 120 passed: did not reproduce  | 90 of 90    |
| Random delays up to 80 ms on sync requests and events | 4 of 24 runs failed (stock transfers) | 42 of 42    |

More stock-only runs on the old code with the same delays failed 2 of 36, 4 of 42 and 2 of 42. The inbox failure never showed by itself; its cause rests on the delay above.

On `claude/stage-5` 16abf469: lint and typecheck clean, `vitest run` 461 files, 3559 tests passed. The loops ran on e093ff78. Build, browser tests and the deploy test were not run again: the only product change is the time `pull` writes down. GitHub CI has not run and nothing is on `main`.

## The public link, first version (2 January 2027)

**A user can now:** publish one page per branch at `/v/<name>` (Settings, Public page), in English and Arabic, and put a separate link on Instagram, Google and print. A guest chooses dine in, delivery or pick-up, sees only what the venue offers, can chat or call, and finds the bookings made in their browser. The owner sees visits and choices per link.

**Proof** on `a6381fb1`: lint and typecheck clean; `vitest run` 3672 passed, 1 skipped, 1 failed; build ok; browser tests `publicpage every-page help reservations guest-ordering` 37 passed. The failure is `statement-budget.test.ts` (sending an order takes 91 statements, 87 allowed), which `claude/stage-5` edcfafa6 fails the same way on its own.

**Not done:** sign-in by code and the guest's account (past visits, orders, points, data download and deletion), own web address opening this page, link preview and search data, gift cards, tickets, waiting list and event requests on the page, counting bookings (`booked`), the full browser suite and the deploy test. Nothing is on `main`.

## Guest account, data rights, link preview, own domain, E3 first slice (2 January 2027)

**A guest can now:** sign in at `/me/<name>` with a code to their mobile, see bookings, receipts and points of all branches, change the name on the table, set their allergies with consent (the venue's host and tables read them from the profile), download their data, delete it, and sign out here or everywhere. A shared `/v/<name>` link shows the venue's name and picture. The venue's own web address opens that page.

**Proof:** `vitest run` on `c1f2ba25` (before allergies): 496 files, 3763 passed, 1 skipped. With allergies: guards, web, guest account and public page tests 344 passed; typecheck and build ok; browser journey `publicpage` passed in English and Arabic.

**Not done:** e-mail sign-in, birthday, preferences, addresses, passes and gift cards in the account; allergies prefilled on the booking page and shop before a code; search data (asked of pay-online); gift cards, tickets, waiting list and event requests on the page; full browser suite and deploy test; no real message account was tried; nothing on `main`.

**For segments' join:** a guest's deletion takes them off bookings through reservations' `guests.erased` listener. If `retention.ts` clears more fields, that listener should clear the same ones.
