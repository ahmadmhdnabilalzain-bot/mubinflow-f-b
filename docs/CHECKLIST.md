# Is everything there? MubinFlow F&B against its promises

Checked on 2 January 2027 against `claude/stage-2` (commit 7edd9f8). Devices and delivery apps were read on `claude/devices` and `claude/delivery`. The report, with the ten gaps that matter most, is [build/reports/audit.md](build/reports/audit.md).

**States.** `done`: works from the screen to the database and a named test proves it. `partly`: some of it is there. `missing`: nothing usable. `being built`: on another branch, not joined yet.

**`done` is not the project's "done".** `main` is at 89b3863, 123 commits behind the branch checked. Under `CLAUDE.md` nothing that is only on `claude/stage-2` counts as done until it is merged with every check green.

In the tables, `api:` is `apps/api/src/modules/`, `web:` is `apps/web/src/`.


## Count per chapter

| Chapter | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| 7.1 POS and order taking | 17 | not yet checked | | | |
| 7.2 Tables and floor service | 13 | not yet checked | | | |
| 7.3 Bills, payments and tips | 16 | not yet checked | | | |
| 7.4 Menu, pricing and images | 14 | not yet checked | | | |
| 7.5 Controls, approvals and cash | 11 | not yet checked | | | |
| 7.6 Kitchen and bar production | 12 | not yet checked | | | |
| 7.7 QR ordering and payment at the table | 13 | 4 | 9 | 0 | 0 |
| 7.8 Own online ordering, kiosk and phone | 8 | 0 | 6 | 2 | 0 |
| 7.9 Delivery aggregators | 9 | 0 | 0 | 0 | 9 |
| 7.10 Own delivery and drivers | 5 | 0 | 0 | 1 | 4 |
| 7.11 Reservations, waitlist and events | 9 | 3 | 3 | 3 | 0 |
| 7.12 Guests, regulars, loyalty and marketing | 14 | 6 | 7 | 1 | 0 |
| 7.13 Bars, lounges and nightclubs | 18 | not yet checked | | | |
| 7.14 Inventory | 15 | not yet checked | | | |
| 7.15 Recipes, costing and menu engineering | 13 | not yet checked | | | |
| 7.16 Purchasing and suppliers | 13 | not yet checked | | | |
| 7.17 Multi-branch, multi-brand, central kitchen and franchise | 9 | not yet checked | | | |
| 7.18 Accounting, cash flow and tax | 14 | not yet checked | | | |
| 7.19 Staff, rota and payroll | 11 | not yet checked | | | |
| 7.20 Compliance and food safety hooks | 11 | not yet checked | | | |
| 7.21 Reporting, alerts and AI | 11 | not yet checked | | | |
| 7.22 Segment packs | 8 | not yet checked | | | |
| 7.23 Hardware | 9 | not yet checked | | | |
| 7.24 Platform, offline, self-hosting and security | 16 | not yet checked | | | |
| 7.25 Onboarding, migration and commercial | 9 | not yet checked | | | |
| **Total** | 58 | 13 | 25 | 7 | 13 |

| Tag | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| Must | 21 | 8 | 9 | 0 | 4 |
| Should | 32 | 5 | 15 | 4 | 8 |
| Differentiator | 5 | 0 | 1 | 3 | 1 |

## 7.7 QR ordering and payment at the table

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.7.1 | M | QR per table, seat, room, sunbed; branded cards | partly | web:pages/print/table-cards; api:floor/application/qr.ts; floor.test.ts:103; e2e/floor.spec.ts:8; table kinds in 1150_floor_core.sql:26 | Card shows brand name only, no logo or colour although both are stored (web:features/identity/brand-dialog.tsx); rooms and sunbeds print as "Table X" |
| 7.7.2 | M | Signed or rotating table token | partly | api:ordering/application/guest/visit.ts (`blockedBy`); guest.test.ts:284,295,342 | Token is static and unsigned. Protection (daily code, or staff opens table) is off by default. "Staff opens" lets a photo order while the table is occupied |
| 7.7.3 | M | View, order, pay only or order-and-pay per area | partly | GuestMode `look/order/pay` (contracts/ordering/guest.ts:16); web:pages/console/guest-ordering; guest.test.ts:391,485 | No "pay only" mode |
| 7.7.4 | M | No app; old phones; Arabic RTL | partly | guest: (own small entry); e2e/guest-ordering.spec.ts:34 (320 px, Arabic) | Tailwind 4 and `target: es2022` need about iOS 16.4 / Chrome 111; no fallback. "Old phone" test only shrinks the window |
| 7.7.5 | M | Orders join the waiter's table bill | done | api:ordering/application/guest/send.ts; guest.test.ts:79,199; e2e/guest-ordering.spec.ts:34 | |
| 7.7.6 | M | Split, tip, pay from phone; receipt by email or WhatsApp | partly | guest:bill.tsx (`Pay`); guest/pay.ts; guest.test.ts:443; e2e:208 | Receipt is a link on the page only; not sent by email or WhatsApp. Paying needs a gateway (only the practice one was tried in e2e) |
| 7.7.7 | M | Waiter confirmation for first orders or alcohol | done | ordering/application/guest-orders.ts:119; web:pages/console/order-rules:86; `acceptGuestLines` in web:features/ordering/order-screen.tsx:181; guest.test.ts:214,228 | Alcohol always waits; the other switch holds all guest orders (no "first order only") |
| 7.7.8 | M | No hidden diner fee; charges shown before payment | done | guest:checkout.tsx:100-110 (rates), bill.tsx (amounts); guest.test.ts:682 (delivery fee) | Send button shows goods total only; no test asserts the charge line is shown |
| 7.7.9 | S | Group names; call waiter; feedback before public review | partly | guest.test.ts:102,403; e2e:34; web:pages/guest/rate | Ordering page never asks for feedback; no public-review link anywhere. Rating is only via a separate card |
| 7.7.10 | S | Code survives table rename or move | partly | token is on the table row (floor/application/editing.ts:64, replaced only in qr.ts:35) | Works by design but no test renames or moves a table and rescans |
| 7.7.11 | S | Recognition by phone code with allergies and favourites | partly | guest:known.tsx; guest/known.ts; guest.test.ts:499,529 | Does not work on a live system: no sender is plugged in (see Faults). No favourites shown |
| 7.7.12 | S | Takeaway and pick-up QR | done | shop QR on web:pages/console/guest-ordering; guest.test.ts:656; e2e:103 | No print layout for that QR |
| 7.7.13 | D | QR works on venue Wi-Fi without internet | partly | docs/modules/ordering.md ("answers by itself"); cards carry `guestUrl()` = cloud address (api:sync/index.ts:57) | A guest scanning a card reaches the cloud, which cannot reach the venue then; no local address or test for it |

## 7.8 Own online ordering, kiosk and phone

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.8.1 | M | Branded web ordering on own domain: pick-up, delivery, scheduled | partly | `/order/:branch`; guest/shop.ts, send.ts; guest.test.ts:638,656,706; e2e:103 | No own domain per restaurant; brand name only, no logo or colour. Pick-up, delivery and later time work |
| 7.8.2 | M | Delivery zones by map, minimum, fees, lead time | partly | zones on web:pages/console/guest-ordering; guest.test.ts:682; e2e:103 | Zones are typed names the guest picks; no map or address check. One lead time for all zones |
| 7.8.3 | S | WhatsApp ordering; Instagram and Google links | partly | menu link reply (api:inbox/application/conversation.ts:78); shop URL can be pasted anywhere | No ordering in WhatsApp (chat does bookings only); no test of the menu link |
| 7.8.4 | S | Call-centre screen: caller ID, address history, branch routing | partly | web:widgets/incoming-call, features/inbox/caller-facts.tsx ("Take order"); inbox.test.ts:503; e2e/inbox.spec.ts:80 | No address history, no routing to another branch; phone systems never tried for real |
| 7.8.5 | S | Self-order kiosk with accessible height and language | partly | `/kiosk` (guest/scan.ts `kioskStart`); guest.test.ts:756; e2e:177 | No accessible-height layout (only larger font); no card payment at the kiosk |
| 7.8.6 | S | Pause or slow orders per channel | partly | shop pause (`pauseShop`), guest.test.ts:638; D: store open/busy/closed per delivery app (pretend app only) | No pause for table QR or kiosk (only "look" mode); no "slow" for own online orders |
| 7.8.7 | S | Branded app | missing | only the staff web manifest (apps/web/public) | No guest app |
| 7.8.8 | D | Bag inserts and next-order offers | missing | web:pages/print/guest-cards has sign-up and rating cards only | No inserts or offers |

## 7.9 Delivery aggregators

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.9.1 | M | All apps' orders into one queue, KDS and stock | being built (claude/delivery) | D: api:channels/application/orders.ts; web:pages/pos/apps; orders.test.ts:54; e2e/channels.spec.ts:36 | No real app can send an order: `connected` is refused; only a pretend app and typing by hand. Deliveroo reader is guessed and off. No assertion of a stock movement seen |
| 7.9.2 | M | Menu, price, photo, availability push; open, close, busy | being built (claude/delivery) | D: channels/application/menu.ts `sendMenu`, setup.ts `setStore`, `tellAvailability`; two-servers.test.ts:71,82 | Pushes reach the pretend app only. By-hand apps get an Excel export of the menu; their open/busy state is not sent |
| 7.9.3 | M | Auto-accept with limits, loud alert, escalation | being built (claude/delivery) | D: domain/rules.ts; web:widgets/app-orders-alert; orders.test.ts:139,166; e2e:76 | Auto-accept ignores `price_differs` (orders.ts `arrived`); chime is silent until the browser was tapped; no phone or SMS escalation |
| 7.9.4 | M | Per-platform mark-up and item mapping report | being built (claude/delivery) | D: delivery-apps/menu-tab.tsx (own price, unmatched names, Export); orders.test.ts:151; statement.test.ts:124 | No separate mapping report of matched names |
| 7.9.5 | S | Payout reconciliation | being built (claude/delivery) | D: payouts.ts, domain/statement.ts, payouts-tab.tsx; statement.test.ts:50-112; test/app-to-books.test.ts:80,105; e2e:92 | File import only; column set never tried on a real statement |
| 7.9.6 | S | Missing-item and dispute log with photo evidence | being built (claude/delivery) | D: differences list with state and a message to send (e2e:92) | No photo upload, no entry for a missing-item complaint outside a statement |
| 7.9.7 | S | Profit per platform after commission, packaging, ads | being built (claude/delivery) | D: payouts.ts `profit`; profit-tab.tsx; app-to-books.test.ts:157 | No advertising cost |
| 7.9.8 | S | Manual entry fallback | being built (claude/delivery) | D: `typeOrder`; features/channels/type-order.tsx; orders.test.ts:210,219; e2e:36 | |
| 7.9.9 | D | Commission audit against contract rate | being built (claude/delivery) | D: app terms vs statement (`commission_differs`); statement.test.ts:57,74; e2e:92 | One flat rate and per-order fee per app |

## 7.10 Own delivery and drivers

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.10.1 | S | Driver app, assignment, batching, status, proof of delivery | being built (claude/delivery) | D: channels/application/drivers.ts; web:pages/console/drivers; drivers.test.ts:51,92; e2e:127 | No batching, no proof of delivery (photo, signature or code). "App" is a console web page |
| 7.10.2 | S | Cash float and settlement per driver | being built (claude/delivery) | D: `handInCash`, `channels.cash_handed`; drivers.test.ts:51 | No float issued to a driver; cash lands in no till shift (`setDriverCashDesk` is never called) |
| 7.10.3 | S | Tracking link; zones; pay per trip or hour | being built (claude/delivery) | D: web:pages/guest/track; `track`; drivers.test.ts:51; e2e:127; shop zones | Staff must copy the link, guest is not sent it; no driver pay |
| 7.10.4 | S | Third-party courier dispatch | missing | nothing in either tree | All of it |
| 7.10.5 | S | Vehicle, licence, permit expiry | being built (claude/delivery) | D: DRIVER_DOCUMENTS; drivers.test.ts:119; statement.test.ts:150 | Plate only for the vehicle; no separate permit type; only an expired licence blocks assignment |

## 7.11 Reservations, waitlist and events

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.11.1 | M | Diary linked to floor plan; phone, walk-in, web widget | partly | web:pages/pos/host (timeline, `FloorPlan`); pages/guest/book; reservations.test.ts:45,305; e2e/reservations.spec.ts:23,67,99 | No embeddable widget: only a hosted page, and default frame headers (apps/api/src/app.ts:64) block embedding. Rest works |
| 7.11.2 | M | Confirmations and reminders by WhatsApp and SMS | done | api:inbox/application/listeners.ts:104-124; inbox.test.ts:112,142; reservations.test.ts:235; two-servers.test.ts:95 | Meta and SMS providers never tried for real |
| 7.11.3 | M | Waitlist with quoted time | done | pos/host; reservations.test.ts:168; availability.test.ts:110; e2e:23 | |
| 7.11.4 | S | Deposits, card hold, no-show and late-cancel fees | partly | booking-rules; amounts stored (booking.ts:229,461); manual deposit on pos/deposits; till.test.ts:376; online.test.ts:246 | Guest cannot pay a deposit online, no card hold, no fee is ever charged; till deposit is not linked to a reservation |
| 7.11.5 | S | Table combinations, turn-time, pacing per 15 min | done | reservations/domain/availability.ts; availability.test.ts:66,75,83; reservations.test.ts:81 | |
| 7.11.6 | S | Reserve with Google and other channels | missing | docs/modules/reservations.md "Open" | All of it (own page and chat booking only) |
| 7.11.7 | S | Private events: enquiry to final invoice | missing | no table, contract or screen | All of it |
| 7.11.8 | S | Occasion notes passed to service team | partly | occasion in booking form; cake and note icons on pos/host:299; reservation-dialog | `openForReservation` (ordering/application/events.ts) passes neither occasion nor notes to the waiter's order or kitchen; no test |
| 7.11.9 | D | Booking value forecast for prep and rota | missing | | All of it |

## 7.12 Guests, regulars, loyalty and marketing

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.12.1 | M | Profile by phone: history, notes, allergies, likes, dislikes | done | web:pages/console/guest-profile; guests.test.ts:17; flows.test.ts:99,162; e2e/guests.spec.ts:4 | "Likes" are only order history, tags and a note |
| 7.12.2 | M | Attach to seat or tab in two taps, by phone, regular number, QR | partly | More > Guests, allergies and notes > search (order-dialogs.tsx:270-312); ordering.test.ts:852 | At least three taps plus typing; per order only (no seat, no tab); no QR |
| 7.12.3 | M | Allergy and preference to waiter screen and kitchen ticket | done | ordering orders.ts:191, lines.ts:99; ticket-card.tsx:86; ordering.test.ts:289,323,852; e2e/ordering.spec.ts:71-95 | A guest attached after items were added does not get "avoid" removals applied to them (allergy check still runs on send) |
| 7.12.4 | M | Consent, opt-out, export, deletion | done | guest-profile/privacy.tsx; pages/guest/unsubscribe; privacy.test.ts:118,248; inbox.test.ts:720 | |
| 7.12.5 | S | Monthly spend, rhythm, favourites, last visit | done | guest-profile/overview.tsx; domain/habits.test.ts:59,92; flows.test.ts:162 | |
| 7.12.6 | S | Lapse alert with suggested action | done | pages/console/guests-slipping; flows.test.ts:266; rhythm.test.ts:32,68 | |
| 7.12.7 | S | Points, stamps, tiers, cashback, birthday; earn and burn offline | partly | guests-loyalty; pos/pay rewards; flows.test.ts:162; value.test.ts:88; two-servers.test.ts:213 | No cashback |
| 7.12.8 | S | Gift cards and store credit: sold, redeemed, expired, liability | partly | guests-credit; pos/pay; privacy.test.ts:195,216; value.test.ts:57 | Issuing takes no money and books no liability (see Faults); no way to sell one for payment |
| 7.12.9 | S | Segments and campaigns, WhatsApp, SMS, email, attribution | partly | guests-marketing; privacy.test.ts:306,335; inbox.test.ts:671 | Email is offered but there is no sender: such campaigns fail |
| 7.12.10 | S | Merge duplicates; profiles shared across branches | done | features/guests/merge-dialog.tsx; privacy.test.ts:70; two-servers.test.ts:125,177 | |
| 7.12.11 | S | Do-not-serve list with reason and access control | partly | guest-profile/dialogs.tsx; permission `guests.block`; badge in find-guest and caller card; blocks loyalty and campaigns | Order screen, host screen and reservations never show or stop a blocked guest (`view.ts:154` sends it, no UI reads it); no test of blocking; no list page |
| 7.12.12 | S | Review and complaint inbox with recovery offers | partly | guests-feedback; privacy.test.ts:413; e2e/guests.spec.ts:42 | No external reviews, no recovery offer (answer note only) |
| 7.12.13 | S | Prepaid passes and subscriptions | partly | issue a pass on guests-credit; privacy.test.ts:216 | A pass can never be used: no screen or endpoint redeems it. No subscriptions |
| 7.12.14 | D | "Make it my usual" one-tap order | missing | only "usual" items shown as text | All of it |
