# Is everything there? MubinFlow F&B against its promises

Checked on 2 January 2027 against `claude/stage-2` (commit 7edd9f8). Later in the night more branches were pushed; they were read in a second pass and show as `being built`, or as "On claude/…" in the last column. They were still moving, so their rows can be out of date. Proof was read; of the tests, only those on `claude/stage-2` at 7edd9f8 were run (lint clean, 794 unit and database tests and 78 browser tests passed). The report, with the ten gaps that matter most, is [build/reports/audit.md](build/reports/audit.md).

**Second audit, 2 January 2027.** Rows were re-read against `claude/stage-4` (cfd884f), where `done` also needs the screen; see [build/reports/audit-2.md](build/reports/audit-2.md). Rows that another session had changed on its own branch were left as that session wrote them. The sections on gaps, contradictions and empty promises at the end are from the first audit.

**States.** `done`: works from the screen to the database and a named test proves it. `partly`: some of it is there. `missing`: nothing usable. `being built`: on another branch, not joined yet.

**`done` is not the project's "done".** `main` is at 89b3863, 123 commits behind the branch checked. Under `CLAUDE.md` nothing that is only on `claude/stage-2` counts as done until it is merged with every check green.

In the tables, `api:` is `apps/api/src/modules/`, `web:` is `apps/web/src/`, `guest:` is `apps/web/src/pages/guest/order/`, `o.test` is `ordering/ordering.test.ts`, and `D:`, `del:` and `wt-delivery` or `wt-devices` mean a file on that branch. "Fault N" refers to the numbered faults of the same chapter group in the report.


## Count per chapter

| Chapter | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| 7.1 POS and order taking | 17 | 6 | 9 | 2 | 0 |
| 7.2 Tables and floor service | 13 | 4 | 9 | 0 | 0 |
| 7.3 Bills, payments and tips | 16 | 8 | 4 | 4 | 0 |
| 7.4 Menu, pricing and images | 14 | 0 | 12 | 2 | 0 |
| 7.5 Controls, approvals and cash | 11 | 6 | 5 | 0 | 0 |
| 7.6 Kitchen and bar production | 12 | 5 | 5 | 2 | 0 |
| 7.7 QR ordering and payment at the table | 13 | 4 | 9 | 0 | 0 |
| 7.8 Own online ordering, kiosk and phone | 8 | 0 | 6 | 2 | 0 |
| 7.9 Delivery aggregators | 9 | 3 | 6 | 0 | 0 |
| 7.10 Own delivery and drivers | 5 | 0 | 4 | 1 | 0 |
| 7.11 Reservations, waitlist and events | 9 | 3 | 4 | 2 | 0 |
| 7.12 Guests, regulars, loyalty and marketing | 14 | 7 | 7 | 0 | 0 |
| 7.13 Bars, lounges and nightclubs | 18 | 3 | 2 | 2 | 11 |
| 7.14 Inventory | 15 | 8 | 5 | 2 | 0 |
| 7.15 Recipes, costing and menu engineering | 13 | 8 | 3 | 2 | 0 |
| 7.16 Purchasing and suppliers | 13 | 5 | 4 | 3 | 1 |
| 7.17 Multi-branch, multi-brand, central kitchen and franchise | 9 | 1 | 5 | 3 | 0 |
| 7.18 Accounting, cash flow and tax | 14 | 7 | 2 | 0 | 5 |
| 7.19 Staff, rota and payroll | 11 | 9 | 2 | 0 | 0 |
| 7.20 Compliance and food safety hooks | 11 | 6 | 2 | 1 | 2 |
| 7.21 Reporting, alerts and AI | 11 | 0 | 3 | 3 | 5 |
| 7.22 Segment packs | 8 | 0 | 4 | 2 | 2 |
| 7.23 Hardware | 9 | 0 | 7 | 2 | 0 |
| 7.24 Platform, offline, self-hosting and security | 16 | 4 | 7 | 4 | 1 |
| 7.25 Onboarding, migration and commercial | 9 | 3 | 4 | 2 | 0 |
| **Total** | 298 | 100 | 130 | 41 | 27 |

| Tag | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| Must | 122 | 54 | 56 | 1 | 11 |
| Should | 148 | 41 | 65 | 29 | 13 |
| Differentiator | 28 | 5 | 9 | 11 | 3 |

| Other promises | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| Customer requests (PLAN section 2) | 27 | 13 | 10 | 3 | 1 |
| Authority rules (PLAN section 3) | 73 | 55 | 7 | 2 | 9 |
| Venue type features (PLAN section 4) | 54 | 31 | 11 | 4 | 8 |

## 7.1 POS and order taking

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.1.1 | M | Order types | partly | web:pages/pos/tables; contracts shared/fields CHANNELS; o.test 227 (pre-order); api:ordering/guest.test.ts 656 | No drive-thru or curbside |
| 7.1.2 | M | Product grid, search, favourites, barcode | partly | web:features/ordering/menu-pane.tsx; devices/use-scanner.ts in order-screen.tsx; e2e/devices.spec.ts:235 (label scanned on pos/order) | "Popular" is automatic; staff cannot pick favourites |
| 7.1.3 | M | Modifiers | partly | web:features/ordering/item-sheet.tsx; api:catalog/selling.test.ts 23 | No nested options. An option cannot be taken twice (fault 6). "On the side" is only a note |
| 7.1.4 | M | Kitchen notes, allergy as separate flag | done | item-sheet note; order allergies; o.test 289; e2e/ordering.spec.ts (waiter test) | See faults 2-4 |
| 7.1.5 | M | Combos with choices, upcharges, modifiers inside | done | item-sheet comboSteps; api:catalog/selling.test.ts 46; o.test 159 | |
| 7.1.6 | M | Open price and sale by weight | partly | item-sheet (grams, MoneyField); selling.test.ts 32; e2e ordering (350 g) | Open price has no test. Scale is on claude/devices. On claude/segments: bakery weigh-and-sell screen (pos/weigh; bakery.test "sells by weight..."); practice scale only |
| 7.1.7 | M | Hold, park, recall; reorder last order | partly | web:features/ordering/basket.ts (localStorage); tables page tiles | Unsent items stay on one device. Counter has one basket, no park. No "guest's last order" |
| 7.1.8 | M | 86 from till or kitchen, syncs to QR, web, apps | partly | web:pages/pos/sold-out; guest.test.ts:256; channels/two-servers.test.ts:72 "tells the apps what the venue sold out" | Apps reached is the pretend one only. No way to sold-out from a paired kitchen or waiter screen (fault 8) |
| 7.1.9 | M | Countdown stock | partly | catalog takePortions; o.test 868; sold-out page shows "n left"; e2e/catalog.spec.ts 144 | Order screen, counter and guest page never show the portions left |
| 7.1.10 | M | Correct unsent item without a void | done | basket edit/remove; o.test 372 | Server-side drafts can only be removed, not edited (`changeLine` has no screen) |
| 7.1.11 | M | Future orders with deposit and release time | partly | tables CustomerDialog "Wanted at"; o.test 227; pos/deposits | No deposit tied to an order. Due time shown on no staff screen. Orders can drop off the kitchen screen (fault 1). On claude/segments: bakery advance orders with day, time and deposit (console/bakery; bakery.test); bakeries only, no kitchen release time |
| 7.1.12 | S | Guest count and source | done | order-dialogs DetailsForm covers; channel on every order; o.test 766; guest.test.ts 656 | Covers not asked when seating |
| 7.1.13 | S | Training mode | done | web:pages/pos/practice (link in pos-header); ordering/practice.test.ts:54 (no invoice, stock or entry); e2e/setup.spec.ts:61 | |
| 7.1.14 | S | Fast user switch PIN, card, fingerprint | partly | pos-header "Switch person"; web:pages/public/device; api:identity/identity.test.ts 152 | PIN only. No card or fingerprint, no auto-lock (PIN session lasts 16 h) |
| 7.1.15 | S | Upsell prompts | missing | - | Nothing |
| 7.1.16 | S | Repeat round | done | order-dialogs "Repeat the last round"; o.test 636 | See fault 7 |
| 7.1.17 | D | Voice or natural language entry | missing | - | Nothing |

## 7.2 Tables and floor service

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.2.1 | M | Floor-plan editor, many areas | done | web:pages/console/floor, widgets/floor-plan; api:floor/floor.test.ts 47; e2e/floor.spec.ts 8 | |
| 7.2.2 | M | Live table states | partly | web:pages/pos/tables LOOKS; ordering orders.ts board(); o.test 239 | Has free, seated, ordered, food ready, bill asked. No mains out, paid, needs cleaning |
| 7.2.3 | M | Seat numbers on items | done | order-screen seat select; o.test 484 (split by seat) | Optional; guest phones set none |
| 7.2.4 | M | Courses: hold, fire, timer, rush, fire all | partly | order-screen footer; o.test 201 | No timer or "fire all" button (API only). Starters cannot be held. Cannot rush a sent order |
| 7.2.5 | M | Transfer table, items, seat, server; merge, unmerge | partly | order-dialogs Tables/Move/Waiter forms; o.test 604, 616, 636 | A sent item's seat number cannot change. Merging loses the table's allergies (fault 2) |
| 7.2.6 | M | Move items to an empty table | done | MoveForm; orders.ts moveLines; o.test 616 | |
| 7.2.7 | M | Table lock | partly | orders.ts ctx.lock per table; o.test 95 | No "in use" lock or version check; a stale dialog overwrites another's changes (fault 3) |
| 7.2.8 | M | Handheld waiter app | done | responsive web + manifest; e2e/ordering.spec.ts:42 (390 px); public/sw.js, e2e/devices.spec.ts:207 | Without a connection it keeps the open order but cannot send it |
| 7.2.9 | S | Sections, waiter assignment, covers, turn times | partly | web:pages/console/sections; floor.test.ts 138; e2e/floor.spec.ts | Till ignores sections (no "my tables"). No turn-time report |
| 7.2.10 | S | Call-waiter and bill alerts to handhelds | partly | web:features/ordering/guest-desk.tsx; guest.test.ts 403 | Shown only on the Tables page. No bell, sound or push on POS screens |
| 7.2.11 | S | Service charge per area or party size | partly | api:tax/application/fee-profile.ts (per channel); api:tax/tax.test.ts 66 | No rule by area or party size |
| 7.2.12 | S | Table time limits | partly | Order rules "Mark long stays"; tile "Long stay"; buffet parties timed on console/buffet (segments/counter.test.ts:46; e2e/segments.spec.ts:206) | One branch-wide number on the till; no per-table or booking limit; long-stay mark has no test |
| 7.2.13 | D | Pace alerts | partly | tile "Food is late"; o.test 266 | Late food only; nothing for a table not yet ordered, served or billed |

## 7.3 Bills, payments and tips

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.3.1 | M | Split by seat, item, equal, amount, %; share item | partly | web:features/ordering/bill-dialog.tsx; o.test 456, 484 | No percentage. Screen makes only one item split and one two-way amount split; an item cannot be shared (server can) |
| 7.3.2 | M | Multiple tenders, part payments | done | web:pages/pos/pay; till.test 159; e2e/payments.spec.ts 73 | |
| 7.3.3 | M | Cash, card, wallets, integrated terminal | partly | pos/pay sendToTerminal (page.tsx:145); test/cash-to-drawer.test.ts:118; devices.test.ts:478 | Only the test terminal works: N-Genius refuses. Wallets only via a stand-alone terminal or hosted page, untested. No browser test of a terminal |
| 7.3.4 | M | Refunds full, partial, by item, same method | done | web:pages/pos/refund; till.test 288-360; e2e payments 73 | Online refunds never run against a live gateway |
| 7.3.5 | M | Re-open closed bill with audit | missing | docs/modules/ordering.md says it cannot | Only refund or credit note |
| 7.3.6 | M | Pro-forma bill; reprints marked copy | done | web:pages/print/bill; o.test 575; api:tax/tax.test.ts 112-132; e2e ordering (split test) | Bill is single-language |
| 7.3.7 | M | Tips on card and cash; adjust after authorisation | partly | pos/pay tip buttons; api:people/people.test.ts ~554 | No tip adjustment after the card is taken |
| 7.3.8 | M | Full tax invoice with TRN, also after payment | done | bill-dialog "Invoice for a company"; web:features/tax/invoice-panel.tsx; tax.test.ts 112; e2e/tax.spec.ts 66 | After payment only from the back office, not the till |
| 7.3.9 | M | Cash rounding | done | till settings coin; till.test 73 | |
| 7.3.10 | S | Tip pooling by role or hours | done | web:pages/console/team/payroll/rules.tsx; api:people/domain/share.ts; people.test.ts ~554; domain/pay.test.ts 334 | "Role" is points per person |
| 7.3.11 | S | House accounts, corporate credit, staff meals, owner, room | partly | pos/pay methods room/house/staff meal; till.test 417 | Free-text name only: no accounts, limits, statements or settlement of what is owed; no owner account. On claude/segments: bill signed to a hotel room, with a list of postings for reception (pos/room, console/hotel; hotel.test) |
| 7.3.12 | S | Deposits as liability | done | pos/deposits; till.test 376; api:ledger/domain/posting.test.ts 122 | |
| 7.3.13 | S | WhatsApp payment links, Aani, BNPL | missing | - | Only guest QR/web online pay |
| 7.3.14 | S | Multi-currency cash | missing | - | Nothing |
| 7.3.15 | S | Chargeback log with evidence | missing | - | Nothing |
| 7.3.16 | D | Acquirer choice | done | stand-alone terminal of any bank (till.test 159-200); own Ziina/Stripe keys (gateways.test.ts) | Gateways never run live |

## 7.4 Menu, pricing and images

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.4.1 | M | Categories, sizes, variants, modifiers, day/time availability | partly | console/menu-builder, menu-options; e2e/catalog.spec.ts 92, 205; packages/core/test/schedule.test.ts | No use-case test that a timed menu is hidden outside its hours |
| 7.4.2 | M | Arabic and English names, descriptions, receipts, tickets | partly | publish refused without Arabic (catalog.test.ts:93); features/tax/receipt.tsx; e2e/tax.spec.ts:10; printed paper in both languages (devices/domain/documents.ts) | Pro-forma bill page and kitchen screen show one language |
| 7.4.3 | M | Price lists per channel, branch, area, customer group | partly | console/menu-prices; catalog.test.ts 244 | No area or customer-group price |
| 7.4.4 | M | Happy hour with cut-off for open orders | partly | catalog domain/pricing.ts; selling.test.ts 92; line stores its price | No test of the cut-off. Nothing tells staff; "Repeat round" reprices at today's price |
| 7.4.5 | M | Allergen, diet, halal, alcohol, pork, calories | partly | contracts shared/food.ts; domain/rules.test.ts 37-90; catalog.test.ts 143 | No halal flag (only "pork = non-halal") |
| 7.4.6 | M | Scheduled menu changes, bulk edits | partly | menu and offer start/end dates; catalog.test.ts 215; e2e catalog 160 | Bulk edit is prices only; item changes cannot be scheduled |
| 7.4.7 | M | Photo upload with auto-crop per channel | partly | picture-field.tsx; platform/files.ts (resize); e2e catalog 205 | No cropping at all |
| 7.4.8 | S | Seasonal menus, brunch, buffet, child price | partly | menu schedules; set menus; console/buffet adult and child price and time (segments/counter.test.ts:46; e2e/segments.spec.ts:206) | No brunch package (per head with drinks); buffet only where the pack is on |
| 7.4.9 | S | Draft, preview, approve, publish, history, rollback | partly | menu draft/publish; phone-preview.tsx; catalog.test.ts 93 | No approval or versions/rollback; edits to a live menu are instant |
| 7.4.10 | S | Promotions: BOGO, coupons, bundles, caps, stacking | partly | price rules with priority; set menus | No buy-X-get-Y, coupons, caps or stacking |
| 7.4.11 | S | Image library with provenance | partly | origin own/licensed/ai; menuPictures | Library button is disabled "coming soon". On claude/dishes: a library of 480 dishes with drawn placeholders (packages/dish-library); data only, no screen, no photos |
| 7.4.12 | D | AI illustration, blocked from apps | missing | claude/delivery already keeps AI pictures off apps (channels/application/menu.ts) | No generation |
| 7.4.13 | D | Menu import from photo, PDF, spreadsheet | partly | console/menu-import; catalog.test.ts 470; e2e catalog 182 | Spreadsheet only |
| 7.4.14 | D | AI translation with approval, extra languages | missing | - | Nothing |

## 7.5 Controls, approvals and cash

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.5.1 | M | Permissions to actions and amounts | partly | web:features/identity/role-dialog.tsx; identity.test.ts 103, 115; o.test 409 | Amount limits only for discounts (none for refunds, voids, pay-outs) |
| 7.5.2 | M | Void/discount/comp/refund/price override approval by PIN, card, push | partly | web:app/approval-provider.tsx; identity.test.ts 181; o.test 337, 409; till.test 335 | PIN only. No card, no remote push, no price override at all |
| 7.5.3 | M | Mandatory reasons; void vs waste | done | order-dialogs ReasonField, MadeField; o.test 337, 868; api:stock/stock.test.ts 191 | |
| 7.5.4 | M | Shift, float, paid-in/out, safe drop | done | web:pages/pos/shift; till.test 203, 258; e2e payments 32 | |
| 7.5.5 | M | Blind cash close | done | shift.ts (expected hidden until closed); till.test 203; e2e payments 32 | Recount allowed after seeing the difference (logged) |
| 7.5.6 | M | X and Z reports; business day past midnight | done | pos/shift, console/money-shifts; till.test 203, 274; o.test 101 | Cashier needs manager approval for the X report |
| 7.5.7 | M | No-sale drawer log | done | pos/shift; e2e/payments.spec.ts:32; drawer opens through devices (test/cash-to-drawer.test.ts:55; e2e/devices.spec.ts:275) | Never tried on a real drawer |
| 7.5.8 | M | Immutable audit log | done | platform.refuse_change trigger; console/activity; identity.test.ts 206 | |
| 7.5.9 | S | Bank deposit tracking, petty cash | partly | drawer "Take to bank"; petty cash expenses (ledger/two-servers.test.ts ~70) | No test of the till bank deposit; no slip or confirmation follow-up |
| 7.5.10 | S | Report access by date range and branch | partly | roles per branch; identity.test.ts 103 | No date-range limit |
| 7.5.11 | D | Fraud signals | partly | console/home "attention", console/alerts rules (void after bill, high voids, reprints); insights/alerts.test.ts:174; e2e/insights.spec.ts:49 | No discount-cluster signal; no test of the reprint alert |

## 7.6 Kitchen and bar production

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.6.1 | M | KDS stations, bump, recall, timers, colour ageing | done | web:pages/pos/kitchen, ticket-card.tsx; o.test 159, 239, 266; e2e ordering | Colour changes only at "preparing" and "late". See fault 1 |
| 7.6.2 | M | Printer routing | partly | console/printers (settings/printers); devices.test.ts:142,209; e2e/devices.spec.ts:83 | By station, area, order type, till; not by single item or category. Never tried on a real printer |
| 7.6.3 | M | Backup printer, failed-print alert | done | spare printer on console/printers, backup on console/stations; widgets/print-problems; devices.test.ts:266,280; e2e/devices.spec.ts:136 | Never tried on real hardware |
| 7.6.4 | M | Expeditor with all-day counts | partly | kitchen page "All stations", "All day"; kitchen.ts kitchenBoard | No test of all-day counts. Ready food leaves the pass view at once |
| 7.6.5 | M | Modifier and cancellation tickets | done | devices.test.ts:168 (change and CANCEL slips); KDS "Cancelled" (e2e/ordering.spec.ts:42) | Never tried on real hardware |
| 7.6.6 | M | Mixed printer and KDS; Arabic on both | done | pos/kitchen plus devices paper; devices.test.ts:152 (Arabic on ticket); test/from-till-to-paper.test.ts:35 | Never tried on a real printer |
| 7.6.7 | S | Order-ready screen, pickup shelf | done | web:pages/guest/pickup; o.test 956; e2e ordering (stations test) | |
| 7.6.8 | S | Prep targets, throttling | partly | dish prep minutes (ordering.test.ts:266); "busy kitchen" tap on pos/tables (guest-desk.tsx); guest.test.ts:1037 | Slowing is set by hand, nothing automatic; online and pick-up only |
| 7.6.9 | S | Recipe and plating card on KDS | missing | recipes exist in stock only | Nothing on the kitchen screen |
| 7.6.10 | S | Sync cooking | missing | - | Nothing |
| 7.6.11 | S | Packaging check and bag label | partly | pos/packing (cloud kitchens); segments/counter.test.ts:128; e2e/segments.spec.ts:235 | No bag label printed; cloud-kitchen pack only |
| 7.6.12 | D | Allergy ticket needs chef acknowledgement | partly | ticket-card "I saw the allergy, start"; e2e ordering | Not enforced or recorded as such (fault 4) |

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
| 7.7.11 | S | Recognition by phone code with allergies and favourites | partly | guest:known.tsx; guest/known.ts; guest.test.ts:499,529 | No favourites shown. On claude/stage-2 (7cddc8c): code goes by text message where connected (apps/api/test/guest-code.test.ts) |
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
| 7.9.1 | M | All apps' orders into one queue, KDS and stock | partly | pos/apps (channels/orders.ts); orders.test.ts:54,77; test/app-to-books.test.ts:166; e2e/channels.spec.ts:36 | No real app can send an order: only the pretend app and typing by hand. Deliveroo reader is guessed and off |
| 7.9.2 | M | Menu, price, photo, availability push; open, close, busy | partly | delivery-apps menu and setup tabs (sendMenu, setStore); two-servers.test.ts:72,83 | Pushes reach the pretend app only; by-hand apps get an Excel export |
| 7.9.3 | M | Auto-accept with limits, loud alert, escalation | partly | channels/domain/rules.ts; widgets/app-orders-alert; orders.test.ts:139,166; e2e/channels.spec.ts:76 | Pretend app only. Auto-accept ignores a price that differs; chime silent until the screen was tapped; no phone or SMS escalation |
| 7.9.4 | M | Per-platform mark-up and item mapping report | partly | delivery-apps/menu-tab.tsx (own price, unmatched names, Export); orders.test.ts:151; e2e:36 | No report of which names are matched to which dish |
| 7.9.5 | S | Payout reconciliation | done | delivery-apps/payouts-tab.tsx; domain/statement.test.ts; test/app-to-books.test.ts:80,105; e2e/channels.spec.ts:92 | File import only; never tried on a real statement |
| 7.9.6 | S | Missing-item and dispute log with photo evidence | partly | differences list with state and message to send (payouts-tab; e2e:92) | No photo upload; no entry for a complaint outside a statement |
| 7.9.7 | S | Profit per platform after commission, packaging, ads | partly | delivery-apps/profit-tab.tsx; app-to-books.test.ts:166; e2e:92 | No advertising cost |
| 7.9.8 | S | Manual entry fallback | done | features/channels/type-order.tsx; orders.test.ts:210,219; e2e/channels.spec.ts:36 | |
| 7.9.9 | D | Commission audit against contract rate | done | statement against app terms (commission_differs); statement.test.ts; e2e/channels.spec.ts:92 | One flat rate and per-order fee per app |

## 7.10 Own delivery and drivers

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.10.1 | S | Driver app, assignment, batching, status, proof of delivery | partly | console/drivers; drivers.test.ts:53,155; e2e/channels.spec.ts:127 | No batching; no proof of delivery; the "app" is a console web page |
| 7.10.2 | S | Cash float and settlement per driver | partly | handInCash into the counter's till shift; drivers.test.ts:117; e2e/channels.spec.ts:127 | No float issued to a driver |
| 7.10.3 | S | Tracking link; zones; pay per trip or hour | partly | guest/track; link sent by WhatsApp or SMS; drivers.test.ts:117; e2e:127; shop zones | No driver pay per trip or hour |
| 7.10.4 | S | Third-party courier dispatch | missing | nothing in either tree | All of it |
| 7.10.5 | S | Vehicle, licence, permit expiry | partly | licence, registration, insurance, visa, health card on console/drivers; drivers.test.ts:182 | No delivery permit type; plate only for the vehicle; only an expired licence blocks |

## 7.11 Reservations, waitlist and events

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.11.1 | M | Diary linked to floor plan; phone, walk-in, web widget | partly | web:pages/pos/host (timeline, `FloorPlan`); pages/guest/book; reservations.test.ts:45,305; e2e/reservations.spec.ts:23,67,99 | No embeddable widget: only a hosted page, and default frame headers (apps/api/src/app.ts:64) block embedding. Rest works |
| 7.11.2 | M | Confirmations and reminders by WhatsApp and SMS | done | api:inbox/application/listeners.ts:104-124; inbox.test.ts:112,142; reservations.test.ts:235; two-servers.test.ts:95 | Meta and SMS providers never tried for real |
| 7.11.3 | M | Waitlist with quoted time | done | pos/host; reservations.test.ts:168; availability.test.ts:110; e2e:23 | |
| 7.11.4 | S | Deposits, card hold, no-show and late-cancel fees | partly | booking-rules; amounts stored (booking.ts:229,461); manual deposit on pos/deposits; till.test.ts:376; online.test.ts:246 | Guest cannot pay a deposit online, no card hold, no fee is ever charged; till deposit is not linked to a reservation |
| 7.11.5 | S | Table combinations, turn-time, pacing per 15 min | done | reservations/domain/availability.ts; availability.test.ts:66,75,83; reservations.test.ts:81 | |
| 7.11.6 | S | Reserve with Google and other channels | missing | docs/modules/reservations.md "Open" | All of it (own page and chat booking only) |
| 7.11.7 | S | Private events: enquiry to final invoice | missing | no table, contract or screen | All of it. On claude/segments: enquiry, quote versions, acceptance, deposit and part invoices for catering venues only (console/catering; catering.test; e2e/segments.spec.ts) |
| 7.11.8 | S | Occasion notes passed to service team | partly | occasion in booking form; cake and note icons on pos/host:299; reservation-dialog | `openForReservation` (ordering/application/events.ts) passes neither occasion nor notes to the waiter's order or kitchen; no test |
| 7.11.9 | D | Booking value forecast for prep and rota | partly | bookings raise the expected load of the rota suggestion (people/application/suggest.ts); people/suggest.test.ts:55; e2e/people.spec.ts:459 | Head count only, no money value; nothing for prep |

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
| 7.12.14 | D | "Make it my usual" one-tap order | done | guest order usual.tsx "Add this to my order"; guest.test.ts:713; e2e/guest-rest.spec.ts:246 | On the guest's own phone only, not on the staff screen |

## 7.13 Bars, lounges and nightclubs

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.13.1 | M | Tab by name, card or table; move bar to table | being built | web:features/ordering/order-dialogs.tsx (name, move items); api:ordering/ordering.test.ts:602-634; on branch claude/nightlife: web:pages/pos/bar; nightlife.test "opens by name or card, moves to a table..."; e2e/nightlife.spec.ts | Not yet joined |
| 7.13.2 | M | Card pre-authorisation, top-up, walk-out | being built | Only deposits (/pos/deposits), which take money, not a hold; on branch claude/nightlife: application/tabs.ts holdCard, walkOut; nightlife.test "takes what the card holds from a walk-out..." | Not yet joined. Hold is a typed approval code; no connected card terminal |
| 7.13.3 | M | Happy hour, ladies' night, event pricing | done | /menu/prices; api:catalog/domain/pricing.ts; packages/core/test/schedule.test.ts:11-28; api:catalog/catalog.test.ts:244; e2e/catalog.spec.ts:160 | By day, time, date, branch, channel. Nothing depends on who the guest is |
| 7.13.4 | M | Spirits by measure/bottle/glass/jug; cocktails as recipes | done | Sizes with recipe scale (`scaleBp`) and option recipes; api:stock/stock.test.ts:148 | Generic sizes; no bar preset |
| 7.13.5 | M | Fast bar mode: two-tap, repeat round, low light | being built | /pos/counter; repeat: order-dialogs.tsx "more.repeat", ordering.test.ts:636; on branch claude/nightlife: web:pages/pos/bar (one-tap drinks, "Same again", dark theme); e2e/nightlife.spec.ts | Not yet joined |
| 7.13.6 | S | Minimum spend with live meter and shortfall | being built | Only in GLOSSARY.md; on branch claude/nightlife: web:pages/pos/vip, features/nightlife/order-meter.tsx; nightlife.test "shows what is left of the minimum and charges the shortfall"; e2e/nightlife.spec.ts | Not yet joined |
| 7.13.7 | S | Bottle service, leftover bottle storage | missing | none | All. On claude/nightlife: leftover bottles kept with level and expiry (web:pages/pos/cloakroom; e2e/nightlife.spec.ts); no bottle-service packages |
| 7.13.8 | S | Cover charge, tickets, credit, wristbands, re-entry | being built | none; on branch claude/nightlife: application/door.ts; nightlife.test "charges the cover on a bill...", "sells entry tickets..."; web:pages/pos/door | Not yet joined. Tickets are sold by staff only, not online |
| 7.13.9 | S | Guest list, door check-in, headcount | being built | Device kind "Door and entry" with nothing behind it; on branch claude/nightlife: web:pages/pos/door; nightlife.test "counts people, keeps to capacity...", "follows the guest list..."; e2e/nightlife.spec.ts | Not yet joined |
| 7.13.10 | S | Promoter and host commission | being built | none; on branch claude/nightlife: web:pages/console/nights (promoters), night-detail Profit tab; domain/rules.test.ts | Not yet joined. Commission is worked out, not paid or booked |
| 7.13.11 | S | VIP table map, price by night | missing | floor quick setup only has a "VIP" area | All. On claude/nightlife: VIP tables with a minimum spend per night and bookings (pos/vip, night-detail); a list of tables, not a map |
| 7.13.12 | S | Drink tokens and comps with per-manager limits | being built | api:ordering/application/discounts.ts; ordering.test.ts:409; on branch claude/nightlife: application/comps.ts; nightlife.test "stops a manager at their nightly limit and takes a token once" | Not yet joined. One limit setting for all managers |
| 7.13.13 | S | Age-check prompt and refusal log | partly | /pos/safety and /compliance/alcohol ID dialog; api:compliance/compliance.test.ts:595; e2e/compliance.spec.ts:183 | Staff are never prompted when adding alcohol or shisha (no screen in ordering reads `minAge`); only guest-phone orders wait for staff. Log not tied to the order. On claude/nightlife: door shows the minimum age and logs refusals and ID seen; starting shisha needs an age tick; still no prompt when alcohol is added to an order |
| 7.13.14 | S | Pour variance | done | /stock/usage; api:stock/application/reports.ts; stock.test.ts:306-345 | Per ingredient; not per bottle, shift or bartender |
| 7.13.15 | S | Shisha: flavours, coals, session time, deposit | partly | Item type, flavours as options, permit and hours (api:compliance/application/serving.ts) | Coal rounds, session timer, seat limit, pipe deposit. On claude/nightlife: session timer, coal rounds, flavours and permit seat limit (pos/shisha; nightlife.test "keeps to the seats of the permit..."); no pipe deposit |
| 7.13.16 | S | Cloakroom and lost property | being built | none; on branch claude/nightlife: web:pages/pos/cloakroom; nightlife.test "numbers tickets from one each night..." | Not yet joined |
| 7.13.17 | D | DJ and event profit | being built | none; on branch claude/nightlife: application/report.ts; night-detail Profit tab; e2e/nightlife.spec.ts | Not yet joined. Profit is takings less fee, promotion and commissions; cost of drinks and staff left out |
| 7.13.18 | D | Live floor view of spend against minimum | being built | none; on branch claude/nightlife: web:pages/pos/vip (live spend bars); e2e/nightlife.spec.ts | Not yet joined. A list of tables, not a floor map |

## 7.14 Inventory

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.14.1 | M | Purchase, stock and recipe units with conversions | done | Packs: web:features/stock/ingredient-form.tsx, units.tsx; api:purchasing/domain/amounts.test.ts:5; stock/domain/domain.test.ts:142 | One pack level (no case-of-boxes chain) |
| 7.14.2 | M | Auto depletion incl. modifiers and packaging | done | api:stock/application/sales.ts; stock.test.ts:148; domain.test.ts:79 | - |
| 7.14.3 | M | Low-stock alerts (push/email/WhatsApp) and suggested order | partly | api:stock/application/movements.ts `announceLow`; stock.test "says at once that meat fell under 5 kg"; 09:00 list; /purchasing/orders says why a supplier | Alert is in-app only: no push, email or WhatsApp. On claude/supply-rest. |
| 7.14.4 | M | Several stores per branch | done | `stock.place`; move between store rooms on /stock; stock.test "moves stock between the store rooms" | - On claude/supply-rest. |
| 7.14.5 | M | Full and partial counts on phone, blind | done | /stock/count; stock.test.ts:306; e2e/stock.spec.ts:7 (phone size) | Daily and per-place count kinds have no test |
| 7.14.6 | M | Waste log with reason, photo, value | done | /stock/log with "See the photo"; stock.test.ts; e2e/stock "the photo taken of wasted food can be seen again" | - On claude/supply-rest. |
| 7.14.7 | M | Actual against theoretical variance | done | /stock/usage; stock.test.ts:306-345 | - |
| 7.14.8 | S | Batch, expiry, FEFO, labels | done | domain.test.ts:205; purchasing.test.ts:103; /print/label; e2e/compliance.spec.ts:183 | Label is typed by hand, not printed from a batch or production |
| 7.14.9 | S | Scale link and scale barcodes | partly | api:devices/domain/barcode.ts; devices.test "prints a label the till can read back", "reads the weight"; features/devices/scale-button.tsx; e2e/devices | Barcode carries weight, not price; no real scale tried |
| 7.14.10 | S | Open bottles by weight or tenths | partly | `bottleQty`; web:features/stock/units.tsx; /stock/count starts in bottles, decimals accepted | No test; no weighing with tare |
| 7.14.11 | S | Negative-stock policy and back-dated recalculation | partly | `toFix` flag, api:stock/application/ingredients.ts:157; stock.test.ts:214 | No policy setting, no recalculation of earlier costs |
| 7.14.12 | S | Transfers between stores and branches | done | /stock/transfers; between store rooms on /stock; refusal with reason and pictures; stock.test, stock/two-servers.test, e2e/stock | A move inside a branch has no dispatch and receipt step. On claude/supply-rest. |
| 7.14.13 | S | Returnables | missing | none | All |
| 7.14.14 | S | Non-food stock and breakage | partly | Categories `packaging`, `cleaning`, `other` | No uniforms or smallware, no breakage reason, no test |
| 7.14.15 | D | Forecast by weekday, season, booking, event | missing | Suggestions use level plus 4-week average (api:purchasing/application/orders.ts) | All |

## 7.15 Recipes, costing and menu engineering

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.15.1 | M | Recipes by weight, cost and margin | done | /stock/recipes; e2e/stock.spec.ts:7; stock.test.ts:252 | - |
| 7.15.2 | M | Sub-recipes | done | Prep items; domain.test.ts:98,122; stock.test.ts:347 | - |
| 7.15.3 | M | Yield and trim loss | done | `usableBp`, ingredient form; domain.test.ts:98; planned/actual batch stock.test.ts:347 | By-products of one fish not split |
| 7.15.4 | M | Cost method choice | done | /stock/recipes costing dialog; stock.test.ts:252; stock/two-servers.test.ts:117 | - |
| 7.15.5 | M | Recipe versions with effective dates | partly | `stock.recipe_version`; cost frozen at sale, stock.test.ts:167 | No effective date (cannot schedule a change); no screen lists old versions |
| 7.15.6 | S | Packaging, garnish, staff-meal cost | partly | Takeaway-only lines (domain.test.ts:79); staff meal on /stock/log | No test records a staff meal |
| 7.15.7 | S | Cost by channel incl. each app after commission | done | /delivery-apps profit tab (per app), app-to-books.test "shows what the app leaves..."; /reports profit_channels; till-to-reports.test | No per-dish view by channel; channel report uses one commission rate |
| 7.15.8 | S | Menu engineering matrix | done | /stock/menu-engineering; stock.test.ts:167; domain.test.ts:235 | - |
| 7.15.9 | S | Price-rise alert with dishes and suggested price | done | api:stock/application/recipes.ts:230; stock.test.ts:275-282; suggested price on /stock/recipes | Suggested price is on the page, not in the alert |
| 7.15.10 | S | Substitute ingredients | missing | none | All |
| 7.15.11 | S | Allergen roll-up to dish | done | stock.test.ts:420; web:pages/console/menu-item/page.tsx:400-422 ("mark them"); /stock/recipes warning | Staff must press to copy it onto the menu item |
| 7.15.12 | S | Recipe book with photos and method, locked | partly | Method text in recipe editor; `stock.recipes` locks editing | No photos; no book for cooks (/stock/recipes needs `stock.view_cost`, which kitchen lacks) |
| 7.15.13 | D | What-if simulator | missing | Only previews: costing method, bulk menu price change | Supplier price and portion what-if |

## 7.16 Purchasing and suppliers

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.16.1 | M | Supplier record | done | /purchasing/suppliers; purchasing.test.ts:197,262; e2e/purchasing.spec.ts:12 | Minimum order only warns; one contact |
| 7.16.2 | M | Price list with full history | done | Price list tab; e2e/purchasing.spec.ts:12; bill price history stock.test.ts:268 | - |
| 7.16.3 | M | Request, approval, order, receipt, bill: three-way match | partly | purchasing.test "needs a manager above that percentage"; bill shows the difference from the order and the delivery | No separate purchase request. Only lines tied to a delivery of an order are compared with its price. On claude/supply-rest. |
| 7.16.4 | M | Short, damaged, substituted; credits and returns | partly | Refused packs, partly received, close a short order, credit with returned qty; purchasing.test "lets a short order be closed" | A substitute is an unlinked extra line. On claude/supply-rest. |
| 7.16.5 | M | Payables ageing and due reminders | partly | /money/pay-suppliers: overdue and due in 7 days (web:features/ledger/bills.tsx:70) | No age buckets, no reminder notification |
| 7.16.6 | S | Send orders by WhatsApp/email/PDF; standing orders | partly | Send by email or WhatsApp, supplier confirms by link; purchasing/sending.test, e2e/purchasing; /print/purchase-order | No standing orders. Real email service and WhatsApp template never tried. On claude/supply-rest. |
| 7.16.7 | S | Receiving checks: temperature, expiry, photo | done | purchasing.test (temperature, "asks why goods past their date were taken"); e2e/purchasing "a delivery photo can be seen again" | - On claude/supply-rest. |
| 7.16.8 | S | Bill capture by photo with line matching | done | /purchasing/bills/read; purchasing/reading.test; e2e/purchasing "photographs a bill" | Real reader never tried against the Claude API. On claude/supply-rest. |
| 7.16.9 | S | Compare quotes; preferred and backup supplier | missing | Suggestions just take the latest price recorded | Comparison view, preferred, backup |
| 7.16.10 | S | Rebates, free goods, consignment | missing | none | All |
| 7.16.11 | S | Post-dated cheque register | done | /money/pay-suppliers cheques tab; api:ledger/application/payables.ts; ledger/ledger.test.ts:279 | Cloud only |
| 7.16.12 | D | Supplier e-invoice intake into stock and payables | being built | /einvoicing "From suppliers" list; tax/tax.test.ts:311 | Turning one into a bill is on claude/accounts-rest, not joined |
| 7.16.13 | D | Supplier portal and price benchmark | missing | none | All |

## 7.17 Multi-branch, multi-brand, central kitchen and franchise

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.17.1 | M | One login, consolidated reports | partly | /reports over all branches; branch switcher; "All branches" on money pages | Stock and variance are per branch; no test adds two trading branches together |
| 7.17.2 | M | Central menu with local overrides | done | Menu branches, price rules per branch, item "not in branches"; catalog.test.ts:177,244 | - |
| 7.17.3 | S | Several brands from one kitchen, separate menus and reports | partly | Brands, menus, items per brand; brand logo on table cards (e2e/guest-rest); brand on packing bags; /money/profit brand filter | Kitchen tickets show no brand; no test of profit by brand |
| 7.17.4 | S | Central kitchen: plan, batch, order, dispatch, transfer price | partly | /stock/transfers requests and totals (page.tsx:97); batches on /stock/log; stock.test.ts:381 | No production plan beyond the request total; transfers at cost, no transfer price |
| 7.17.5 | S | Multiple legal entities and TRNs | missing | One `trn` on `identity.company` (migration 0002) | All |
| 7.17.6 | S | Franchise: royalty, fee, locked menu, score | missing | none | All |
| 7.17.7 | S | Branch groups, area managers, scheduled roll-outs | partly | A role can be given per branch (`identity.user_role`); identity tests :103 | No groups, no scheduled roll-out |
| 7.17.8 | S | Food court, hotel outlets, shared stock | missing | Venue type labels only (segments brief not built) | All. On claude/segments: hotel outlet room charges and package inclusions; no food court or shared stock |
| 7.17.9 | D | Branch benchmarking with causes | partly | /reports branches (sales, food cost, voids, net profit side by side) | No causes; no test compares two trading branches |

## 7.18 Accounting, cash flow and tax

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.18.1 | M | Automatic daily journal from sales, tenders, tax, tips, discounts, cost of sales | done | api:ledger/application/handlers.ts; api:ledger/domain/posting.test.ts; apps/api/test/till-to-books.test.ts; web:pages/console/accounts | Discounts are netted into sales, no own account |
| 7.18.2 | M | VAT per line, VAT report, audit-ready export | done | tax/invoice.test.ts:60; tax/tax.test.ts:184 (report, audit file); e2e/tax.spec.ts:10; /money/vat | Boxes 3, 6, 7, 10 (imports, reverse charge) not recorded; audit file layout not checked against FTA |
| 7.18.3 | M | Expenses, payables, receivables, bank and cash accounts | being built | ledger.test.ts:260, 308; e2e/ledger.spec.ts:21; on branch claude/accounts-rest: /money/customer-accounts, ledger/house-accounts.test.ts | Not yet joined. No browser test |
| 7.18.4 | M | Card, cash, aggregator settlement matching to bank | done | /money/payouts, /money/bank, /delivery-apps payouts; app-to-books.test "enters the payout..."; ledger.test.ts:308; e2e/channels, e2e/ledger | No real gateway or app statement tried |
| 7.18.5 | M | P&L by branch, balance sheet, cash-flow statement | being built | api:ledger/application/reports.ts `statements`; features/ledger/statements.tsx | No test of balance sheet or cash flow here; tests are on claude/accounts-rest |
| 7.18.6 | M | Export to Xero, QuickBooks, Zoho, Tally, Odoo | being built | api:ledger/domain/export.ts; ledger.test.ts:385 (Xero only) | Tests of the other four are on claude/accounts-rest; none tried in the target program |
| 7.18.7 | S | E-invoicing through accredited provider, B2B sales and purchases | being built | tax.test.ts:258; tax/two-servers.test.ts:71; /money/e-invoicing | Test provider only; PINT AE XML and supplier e-invoice to bill are on claude/accounts-rest |
| 7.18.8 | S | Cash-flow forecast: rent cheques, payroll, suppliers, VAT, loans | being built | api:ledger/application/forecast.ts; ledger.test.ts:308; e2e/ledger.spec.ts:57; /money/cash-flow; on branch claude/accounts-rest: /money/expenses loans tab, ledger/assets-loans.test.ts:175 | Not yet joined. No browser test |
| 7.18.9 | S | Configurable levy stack with correct VAT order | done | packages/core/test/tax.test.ts:67; tax.test.ts:66; /settings/charges | One fee field per branch (no several levies at once) |
| 7.18.10 | S | Budget vs actual; prime cost daily or weekly | partly | /money/budget; web:pages/console/profit/page.tsx (prime line); ledger.test.ts:394 | Test checks only that a budget is saved; prime cost is computed in the page, untested |
| 7.18.11 | S | Fixed assets, depreciation, prepaid rent and fees | done | ledger.test.ts:400 (equipment), :308 (rent spread) | Selling or scrapping equipment is a manual entry |
| 7.18.12 | S | Corporate-tax working papers; period lock | done | ledger.test.ts:181 (lock), :389; /money/accounts | Only the relief case is tested; 9% calculation has no test |
| 7.18.13 | S | Accountant login at no extra charge | done | built-in `accountant` role; tax.test.ts:207-252; plans are priced by branch, not by user | - |
| 7.18.14 | D | Daily true profit per branch, channel, dish | partly | /money/profit; /reports profit_channels and profit_dishes; till-to-reports.test "has the cost the books have" | Per dish is after ingredients, commission and card fees, not full net |

## 7.19 Staff, rota and payroll

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.19.1 | M | Staff records, roles, PINs, documents | done | api:people/people.test.ts:60, 103; e2e/people.spec.ts:47, 80; /team/staff, /settings/people | - |
| 7.19.2 | M | Clock in/out, breaks, late and absence | done | people.test.ts "marks who came late and who did not come..."; domain/pay.test.ts:249; e2e/people; /clock, /team/attendance | - |
| 7.19.3 | S | Rota with labour-cost target, swaps, leave | done | people.test.ts:235, 378; e2e:80, 135; /team/rota | Target line itself untested |
| 7.19.4 | S | Payroll with WPS file, allowances, deductions, advances, overtime, end of service | done | people.test.ts:406, 519; domain/pay.test.ts; e2e:157; /team/payroll | WPS layout not tried with a bank |
| 7.19.5 | S | Expiry reminders: visa, labour card, EID, health card, training | done | people.test.ts:214; application/reminders.ts; DOCUMENT_KINDS | - |
| 7.19.6 | S | Service charge and tips into payroll | done | people.test.ts:549, "follows hours until the month is locked, then counts late ones in the next"; pay.test.ts:334 | - |
| 7.19.7 | S | Staff app: rota, payslip, leave, announcements, several languages | partly | pos/my; /team/announcements; people/announcements.test; e2e/people "writes to the team in two languages..." | Screens are English and Arabic only (announcements in nine) |
| 7.19.8 | S | Staff meal, breakage, uniform deductions within limits | done | domain/pay.test.ts:188; ledger.test.ts:488; web:pages/console/team/payroll/extras.tsx | Limits marked "not in docs/research" (labour.ts) |
| 7.19.9 | S | Sales and upsell performance, commission | partly | /team/performance (sales, average bill); people.test "...pays commission on what each sold" | No upsell measure beyond average bill, which no test checks |
| 7.19.10 | S | Training records and digital checklists | done | /team/training, /team/tasks; people.test.ts:593; apps/api/test/staff-to-compliance.test.ts; e2e/people (training, checklist) | No certificate scan on the compliance list |
| 7.19.11 | D | Rota suggestion from forecast covers | done | /team/rota; people/suggest.test "follows past sales and bookings, waits for a person..."; e2e/people "the manager accepts suggested shifts..." | Guest numbers drive waiters and cooks only |

## 7.20 Compliance and food safety hooks

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.20.1 | M | Bilingual tax invoice and receipt, required fields, gapless numbers | being built | features/tax/receipt.tsx; tax/invoice.test.ts:77, 88; e2e/tax.spec.ts:10 | Arabic option names on print and buyer address at the till are on claude/accounts-rest |
| 7.20.2 | M | Retention and export of records for the legal period | partly | append-only tables; /settings/subscription "Download everything"; operator/leaving.test; deploy/nightly.sh | No retention setting or legal hold; deleting after the legal years is not automated |
| 7.20.3 | S | Fridge, freezer, cooking, delivery temperature logs, manual or sensor | done | compliance.test.ts:183, 325; purchasing.test.ts:88; e2e/compliance.spec.ts:27; /safety | Manual only, no sensors |
| 7.20.4 | S | Opening, closing, cleaning checklists with photo and signature | done | e2e/compliance.spec.ts:52 (signature); people.test.ts:593 (photo); web:features/compliance/check-dialog.tsx | Two separate checklist systems: /safety signs, /team/tasks has no signature |
| 7.20.5 | S | Batch trace supplier to dish to customer, recall report | partly | api:compliance/application/trace.ts; compliance.test.ts:412, 441; apps/api/test/from-supplier-to-books.test.ts:135; e2e:122 | Dishes are "all sold while the batch was in the house", not by recipe; no guests/customers to contact |
| 7.20.6 | S | Document vault with renewals | done | packages/uae-rules/src/licences.ts; compliance.test.ts:38, 83, 105; e2e:6; /compliance/licences | - |
| 7.20.7 | S | Inspection mode | done | application/inspection.ts; compliance.test.ts:509; e2e:77 | - |
| 7.20.8 | S | Incident log: illness, injury, allergen, complaint | done | compliance.test.ts:487; e2e:104; /compliance/incidents | - |
| 7.20.9 | S | Alcohol controls: areas, hours, age check, pork and alcohol separation | being built | api:compliance/application/serving.ts; compliance.test.ts:545-590; ordering.test.ts:686 | ID prompt is on claude/ordering-faults; no licensed-area flag on tables; pork separation only warns |
| 7.20.10 | S | Calorie and allergen display | done | catalog/domain/rules.test.ts:42, 68; web:pages/guest/order/item-sheet.tsx; pages/print/menu; e2e/catalog.spec.ts:265 | Calories are typed, not from recipes |
| 7.20.11 | D | Food-safety submission to municipal platforms | missing | docs/modules/compliance.md "Open" | No official route (as the item expects) |

## 7.21 Reporting, alerts and AI

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.21.1 | M | Sales by hour, item, category, channel, staff, table, tender, tax | being built | /team/performance (staff); /money/shifts (tender); /money/vat (tax); /orders export; on branch claude/insights: /reports, apps/api/test/till-to-reports.test.ts | Not yet joined. Category means menu section; no browser test |
| 7.21.2 | M | Best and worst sellers, food and drinks apart | being built | /stock/menu; api:stock/application/reports.ts:66; on branch claude/insights: items report and home, food and drinks apart; till-to-reports.test.ts | Not yet joined. No test of the food/drink split seen in it; no browser test |
| 7.21.3 | M | Voids, comps, discounts, refunds report | being built | discount column on /orders; refunds in shift report; activity log; on branch claude/insights: voids, discounts (with comps) and refunds reports; till-to-reports.test.ts | Not yet joined. No browser test |
| 7.21.4 | M | Live owner app with daily summary by WhatsApp or email | partly | /money/profit (live, fits phone: e2e/ledger.spec.ts:88) | No daily summary; no email; owner home page is only a greeting (web:pages/console/home). On claude/insights: owner dashboard on home and an in-app closing summary; still no WhatsApp or email |
| 7.21.5 | M | Every report exports to Excel and PDF; figures match | partly | web:shared/ui/export-button.tsx; apps/api/test/till-to-books.test.ts | No print on /money/payouts and /money/e-invoicing; no test that reports agree (only sale to books). On claude/insights: new reports export Excel and CSV and print; till-to-reports.test.ts ties them to ledger and VAT; the two pages still have no print |
| 7.21.6 | S | Alerts: low stock, high void, cash short, late order, device offline, price rise, negative margin | being built | stock.test.ts:234 (low), :276 (dish cost up); `payments.cash_difference`; on branch claude/insights: insights/alerts.test.ts, till-to-reports.test.ts, /alerts | Not yet joined. High-void and device-offline alerts have no test seen; in-app only |
| 7.21.7 | S | Compare with last week, year, Ramadan, holidays | partly | api:ledger/domain/periods.ts `profitPeriods`; /money/profit | Only previous day-of-week, week, month; no year, Ramadan or holiday comparison. On claude/insights: compare with week, month, year and Ramadan before; no holiday comparison |
| 7.21.8 | S | Custom report builder; scheduled reports | missing | - | All |
| 7.21.9 | S | Sales forecast | being built | people/application/rota.ts:150 (4-week average); ledger/application/forecast.ts `salesByWeekday`; on branch claude/insights: forecast report (Ramadan, holidays), insights/alerts.test.ts and domain.test.ts | Not yet joined. No browser test |
| 7.21.10 | D | Ask in Arabic or English | missing | - | All |
| 7.21.11 | D | Suggested actions with value, approved first | missing | only fixed advice per group on /stock/menu | All |

## 7.22 Segment packs

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.22.1 | S | Cafe: sizes, milk swap, barista label, calibration waste, stamps, name on cup | partly | sizes/options in catalog; stamps guests/flows.test.ts:162; name on ticket (features/ordering/ticket-card.tsx:31) | Barista/cup label; calibration waste reason (WASTE_REASONS) |
| 7.22.2 | S | Bakery: sale by weight, pre-orders with design notes, end-of-day markdown | being built | catalog/selling.test.ts:32; ordering.test.ts:227; features/ordering/item-sheet.tsx (grams); on branch claude/segments: web:pages/console/bakery, pos/weigh; segments/bakery.test.ts; e2e/segments.spec.ts "a bakery takes a cake order..." | Not yet joined. Real scale not connected |
| 7.22.3 | S | Cloud kitchen: multi-brand, no tables, packing station, rider board | partly | brands, counter screen; drivers being built (claude/delivery) | Packing station; rider waiting board not seen on either branch |
| 7.22.4 | S | Catering: quotation, per head, pick list, hire, progress invoices | being built | on branch claude/segments: web:pages/console/catering, catering-event, print/quote; segments/catering.test.ts; e2e/segments.spec.ts | Not yet joined |
| 7.22.5 | S | Hotel/beach: room posting, sunbed map, day passes, inclusions | partly | `room_charge` tender (pages/pos/pay); sunbed table kind (api:floor/domain/layout.ts); no test found | No hotel-system link or room folio; day passes; inclusions; sunbed booking. On claude/segments: room charge, package inclusions, sunbed map and day passes (console/beach, pos/room; hotel.test; e2e/segments.spec.ts); hotel system is a practice one, OPERA link not built |
| 7.22.6 | S | Buffet and brunch | missing | - | Per head, beverage tier, children, time limit |
| 7.22.7 | S | Food truck and events: mobile data, battery, cashless, one-day branch | missing | general venue-server sync only | No pop-up branch for a day; nothing specific |
| 7.22.8 | S | Canteen: prepaid balance, company billing | partly | store credit and `house_account` tenders; payments/till.test.ts:417 | No meal plan; no monthly company statement or bill. On claude/accounts-rest: customer account with statement by date range; still no meal plan |

## 7.23 Hardware

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.23.1 | M | Android, iPad, Windows, browser; no own device | partly | Web app, web:public/manifest.webmanifest; e2e phone viewports | Only desktop Chromium is tested (playwright.config.ts). Safari/iPad and real Android never tried |
| 7.23.2 | M | Receipt/kitchen printers network, USB, Bluetooth; Arabic tested | partly | apps/bridge; devices.test "sends each dish to the printer of its area, once"; from-till-to-paper.test; e2e/devices "cash at the counter prints the receipt..." | Never tried on a real printer; Bluetooth only as a system or serial printer |
| 7.23.3 | M | Cash drawer, barcode scanner, customer display | partly | e2e/devices (drawer opens on cash, label scanned, customer screen); devices.test "prints the invoice, opens the drawer..." | Nothing tried on real hardware |
| 7.23.4 | M | Integrated card terminals | partly | api:payments/application/card.ts sends the amount; devices.test "charges once however often the till asks" | Only a test terminal; N-Genius driver refuses |
| 7.23.5 | S | Label printer, scale, bump bar, kiosk, order-ready screen | partly | pos/labels, kiosk (e2e/guest-rest), pickup screen, number keys as bump bar; e2e/devices weight label | Label printer and scale never tried on hardware |
| 7.23.6 | S | Card/wristband login; caller ID box; buzzers | partly | Caller pop-up from phone systems: api:inbox phone webhook; inbox.test "shows who is calling" | No card or wristband login, no buzzers, no caller ID box |
| 7.23.7 | S | Device health page, remote assistance | partly | /settings/health; upkeep.test; e2e/upkeep; /printers shows printer trouble; read-only support access | Printers not on the health page; support cannot control a device |
| 7.23.8 | S | UPS and 4G failover guidance | missing | nothing in docs/ | All |
| 7.23.9 | D | Published tested-hardware list with UAE suppliers and prices | missing | none | All. No hardware has been tested |

## 7.24 Platform, offline, self-hosting and security

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.24.1 | M | Offline: orders, kitchen print, cash, table moves, receipts on LAN | partly | ordering and payments two-servers tests; e2e/sync; e2e/devices "keeps its open order through a reload..."; https (deploy/box/certificates.test) | Needs a venue server: a cloud-only branch stops; printing never tried on real hardware |
| 7.24.2 | M | No lost/duplicated order on reconnect; visible sync status | being built | sync/chaos.test, two-servers tests; idempotency keys; widgets/server-status | Till can double an order after an allergy question or reload; fix on claude/ordering-faults |
| 7.24.3 | M | No dependence on one main till | done | Browser tills against one server; payments/till.test "lets one of two tills take the same bill" | The venue server itself is a single point |
| 7.24.4 | M | Automatic backup, tested restore | done | deploy/nightly.sh (tests each backup, copies it away); deploy/test.sh; deploy/box/install.test; /settings/health | Copy away needs a drive or folder to be set |
| 7.24.5 | M | Encryption, MFA for managers, device revocation | partly | sealed secrets; TOTP; revoke (identity.test); test/security/accounts.test; https possible | Two-step cannot be required, no recovery (on claude/guest-money); no database or local backup encryption |
| 7.24.6 | M | Card data never stored | done | Hosted gateway pages (api:payments/infrastructure), terminal external; no card columns in migrations | Shown by reading the code only; no test can name it |
| 7.24.7 | M | Data export at any time, incl. on leaving | partly | ExportButton on lists; ledger exportJournal (ledger.test); guest list and person export (privacy.test) | No "export everything"; no leaving process; uploaded files not exportable |
| 7.24.8 | S | Self-hosted installer on mini-PC, updates with rollback, licence surviving long internet loss | partly | deploy/install.sh, update.sh, test.sh "a version that cannot start leaves the old one running" | Linux+Docker only (no Windows installer). Rollback only if the migration fails (see Faults). No offline install of the database image. No licence at all. On claude/installer: health page, cloud-restore and server-swap tests (sync recovery.test, swap.test); installer and update scripts unchanged |
| 7.24.9 | S | Remote access for owners without router ports | done | Venue opens the line, cloud passes requests; sync.test, e2e/sync | Only for cloud-linked venues |
| 7.24.10 | S | Hybrid; switch cloud/local later | partly | e2e/sync.spec (cloud to venue and "Move to the cloud") | A stand-alone venue with its own data cannot later move to a cloud |
| 7.24.11 | S | Public API, webhooks, sandbox, scoped keys | missing | only /api/openapi.json (identity.test); inbound webhooks for payments/phone | No API keys, no outgoing webhooks, no sandbox |
| 7.24.12 | S | UAE data hosting | missing | nothing hosted (docs/HANDOVER.md) | All |
| 7.24.13 | S | Status page, uptime target | missing | /api/health only | All |
| 7.24.14 | S | White-label and reseller console | missing | api:operator/index.ts is an empty stub; docs/build/operator.md | All. On claude/operator: server-only operator console with customers, plans and support access (api:operator tests); no screens, no white-label or reseller |
| 7.24.15 | S | Update windows outside service hours | partly | deploy/box/timing.test and install.test (night only, never with an open shift); update.sh refuses an open shift | On Linux a person runs the update; the automatic one (Windows) was never run |
| 7.24.16 | D | Spare till takeover under a minute | partly | Pair a new screen with a code (e2e/identity); orders live on the server | No takeover test or timing; unsent basket is lost with the device; printers/drawer not re-assigned |

## 7.25 Onboarding, migration and commercial

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.25.1 | M | Set-up wizard by venue type: sample menu, tables, taxes, roles | done | /setup; setup.test "says what is missing, takes a sample menu as a whole and goes live"; e2e/setup "a new café answers the guide..." | - |
| 7.25.2 | M | Import menu, modifiers, recipes, suppliers, guests, gift cards, points, opening stock | partly | /setup/imports; setup.test (check, import, undo per kind); e2e/setup "a file is checked, brought in and undone" | Options and modifiers are not imported |
| 7.25.3 | S | Importers for Foodics, Sapaad, Loyverse, Petpooja, Excel | partly | Excel/CSV column matching; Loyverse item headings (features/setup/columns.test.ts) | Nothing for Foodics, Sapaad or Petpooja; no real export file tried |
| 7.25.4 | S | Parallel run and go-live checklist | done | /setup (go live), /setup/old-till; setup.test "keeps the typed total of each day next to what was sold"; e2e/setup | - |
| 7.25.5 | S | In-app training, videos, practice mode | partly | pos/practice; ordering/practice.test; e2e/setup "in practise mode..." | No training or videos |
| 7.25.6 | S | Support with published response times | missing | none | All (also a business task) |
| 7.25.7 | S | Trial without card; clear exit terms | partly | Public sign-up, company status `trial` (identity.test) | Trial never ends or limits anything; no terms. On claude/operator: server only: trial warns, then limits, then stops new orders (subscriptions.test); no screens, no exit terms |
| 7.25.8 | S | Seasonal pause | missing | Branch dialog offers status "Paused" (web:features/identity/branch-dialog.tsx:92) | Nothing acts on `paused`; no billing pause. On claude/operator: server only: seasonal pause stops new orders and is billed at a share (subscriptions.test, billing.test); no screen |
| 7.25.9 | D | Self-service one-day go-live for a cafe | done | sign-up, /setup; e2e/setup "a new café answers the guide, takes the sample menu and goes live" | Not timed with a real owner; nothing hosted |

## Customer requests (PLAN section 2)

"Proof met" = the plan's own Proof column has been shown by an automated test.

| # | Request | State | Code proof | Plan proof met? (test) | What is missing |
|---|---|---|---|---|---|
| 1 | Create and adjust menus | partly | e2e/catalog "builds a menu...", "happy hour and raises prices"; catalog.test | No. Nothing changes a price then checks till, QR and kitchen. Nearest: guest.test "refuses when the price the guest saw is not the price" | That journey |
| 2 | Automatic pictures for famous dishes | missing | disabled button "Pick from the dish library (coming soon)"; claude/dishes: packages/dish-library (data and test) | No | Whole dish library (docs/build/dishes.md). On claude/dishes: 480 dishes with drawings as data; no screen, no photos |
| 3 | Own pictures: upload, auto-crop, replace | partly | web:shared/ui/image-upload.tsx; platform/files.ts | No. e2e/catalog "adds a picture..." uploads on desktop, not a phone | No cropping (server only shrinks; screens crop on display); no replace button (delete then add) |
| 4 | QR per table, printed and labelled, reissue | done | /print/table-cards; e2e/floor decodes every code and a reissued one; e2e/guest-rest "table cards carry the logo..." | Yes: e2e/floor "a new venue sets up its tables..." `expect(decodeQr(path, size)).toBe(card.url)` for every card, and new code | Yes: e2e/floor, e2e/guest-rest |
| 5 | Scan and pay: call waiter, split, tip, card/Apple/Google Pay, one bill | partly | api:ordering/guest, payments | Partly: e2e "two phones and a waiter at one table"; guest.test "pays my dishes, then a share, then the rest"; e2e "pays from the phone, with a tip" (practice gateway) | Apple/Google Pay and real Ziina/Stripe never tried |
| 6 | Preferences and allergies apply by themselves | being built | ordering `guestForOrder`; guest.test "brings allergies once the phone is proven"; ordering.test "stops an allergen until a person confirms" | Yes: guest.test "brings allergies once the phone is proven" (`rejects ... code: 'allergy'`, "No onion" applied); ordering.test "stops an allergen until a person confirms" | Yes for the plan proof. Allergies lost on table moves and merges: fix on claude/ordering-faults |
| 7 | Regular logged in on arrival in two taps | partly | Attach guest in order screen; /find-guest | No. Nothing timed | No lookup by QR; not two taps (More, Guest, type, pick) |
| 8 | Average monthly spend, visits, favourites, last visit | done | web:pages/console/guest-profile/overview.tsx | Yes: guests/domain/habits.test "spreads the spend over the months of their custom" `toBe(12_160)` | |
| 9 | Tell when a regular disappears | done | api:guests, page guests-slipping | Yes: rhythm.test "finds the usual gap" (1, 6, 30 day rhythms), "misses someone only when clearly past their own rhythm"; flows.test "is noticed once per silence" | |
| 10 | Most-ordered meals and drinks by hour, day, branch, beside profit | done | /reports items, hours, branches with profit_after_cost; till-to-reports.test "shows best sellers of one hour, beside what they earn"; e2e/insights | No. stock.test only `toMatchObject({ sold: 2 ... })` | Yes: till-to-reports.test |
| 11 | Recipes by weight, loss, sauces, packaging, exact cost | done | api:stock, /stock/recipes | Yes: stock/domain/domain.test "takes prepared items apart, with trimming losses at both levels", "scales for size ... packs only takeaway" | |
| 12 | Suppliers with prices, history, licences, orders, bills | done | api:purchasing | Yes: e2e/purchasing "orders what is low, receives it and enters the bill"; test/from-supplier-to-books | Sent by email or WhatsApp (claude/supply-rest); real services untried |
| 13 | Last bill / average of last 3 / weighted | done | stock costing settings | Mostly: stock.test "follows the chosen costing method" (885 average, 1_060 last bill); two-servers "keeps one weighted average". Not one set of bills through all three | One test with three answers |
| 14 | Net profit per dish and per channel; whole business | partly | /reports profit_dishes and profit_channels; /money/profit; till-to-reports.test | Partly: ledger.test "shows profit with the costs that go with the sales"; till-to-books | Partly: ties to the ledger on sales and cost; per dish is not after packaging, fees and overheads; one commission rate for all apps |
| 15 | Inventory: rooms, batch, expiry, deduction, counts, waste, expected vs actual | done | api:stock | Yes: stock.test "counts blind..." (`variance.missingFils toBe(4_000)`); e2e/stock | |
| 16 | Alert when meat under 5 kg | done | stock movements, purchasing suggestions | Yes: stock.test "says at once that meat fell under 5 kg, once for each fall" and "names everything one sale takes under its level"; recall.test | Alert is in-app only; who gets it is by permission |
| 17 | Cash flow and forecast | done | api:ledger/application/forecast.ts, /money cash-flow | Yes: ledger.test "records an expense ... warns before money runs short" (`nowFils 976_500` = `booksFils`) | |
| 18 | Venue types that switch features on | missing | venue type only shapes licence list and check times; claude/segments: pages shown by venue type, e2e/segments.spec.ts | No. Demo has one branch (demo/venue.ts:101, restaurant+lounge) | See venue type section. On claude/segments and claude/nightlife: bakery, catering, hotel and night screens show by venue type only |
| 19 | Till, floor, printer, drawer, display, terminal, shifts | partly | till, floor, shifts; devices: printer, drawer, customer screen, test terminal; e2e/devices | No: never on real hardware | No: never on real hardware. Only a test card terminal |
| 20 | Every UAE authority | partly | uae-rules, tax, compliance, people | No "rule by rule" proof; rules not re-checked against official texts (PLAN section 3) | FoodWatch, real e-invoice provider, official re-check |
| 21 | Very simple setup | partly | /setup; setup.test; e2e/setup "a new café answers the guide..." | No | Partly: guide proven to go-live by a script, not by a first-time person |
| 22 | Cloud or own small server, one installer | partly | deploy/ (Linux, Windows); deploy/box/install.test; deploy/test.sh carries image and database in one file | No: deploy/test.sh does not install with the internet off, and would fail (compose pulls postgres) | No: not installed on a clean machine with the internet unplugged; Windows installer never run |
| 23 | Your operator console | missing | api:operator stub; claude/operator: api:operator tests | No | All. On claude/operator: console for customers, plans, invoices and support on the server only; no screens |
| 24 | No other system needed | partly | modules above | No proof defined | No proof defined. Real hardware, card terminal, e-invoice provider, delivery apps and hotel system are not connected |
| 25 | Order from table code without waiter | done | api:ordering/guest | Yes: e2e "two phones and a waiter at one table" (pizza, "No onion", note, sent, then on /pos/kitchen); guest.test "goes straight to the kitchen and onto the bill" and "waits for staff only where an ID has to be seen" | |
| 26 | Bookings by phone | done | api:inbox, call window | Partly: e2e/inbox "the phone rings on the host screen..." (known caller), change/cancel; inbox.test "turns an unanswered call into a to-do". Unknown number has no browser test or assertion of what is shown | Real phone system never tried |
| 27 | WhatsApp bookings and questions | done | api:inbox, /inbox | Partly: inbox.test "books a table by chat with buttons" (booking + one confirmation); reminder proven separately (reservations.test "sends each reminder once"); not one message to booking to reminder | Never tried against Meta |

## Authorities (PLAN section 3)

"R1"/"R2" = docs/research/01 and 02. "Rules" = packages/uae-rules/src.

| Rule | State | Proof (code, test; start date and source) | What is missing |
|---|---|---|---|
| VAT: 5% included in menu prices | done | core/test/tax.test.ts:27, 33; tax/invoice.test.ts:60; guest/order/charges.test.ts (D1). R1 1.1 (2018). `VAT_RATE_BP` is a bare constant | No `validFrom`/source on the rate |
| VAT: numbered tax invoices | done | invoice.test.ts:77, 88; e2e/tax.spec.ts:10. `SIMPLIFIED_INVOICE_LIMIT` 2018-01-01, Art. 59 | Till cannot take the address needed above AED 10,000 |
| VAT: credit notes | done | tax/credit-note.test.ts:76, 104. R1 1.2 | - |
| VAT: records kept 7 years | partly | `RECORD_RETENTION` 2022-01-01; shown on closing an account (operator/application/leaving.ts); records kept | Nothing enforces retention or deletes after it |
| VAT: nothing can be deleted | done | invoice.test.ts:96; ledger.test.ts:149; tax.test.ts:258 (e-invoice delete refused) | Not checked table by table |
| VAT: return ready to file | partly | tax.test.ts:184; /money/vat. `VAT_RETURN` 28 days (unclear) | Imports and reverse charge boxes not recorded |
| E-invoicing: dates (AED 50m now; others appoint 31 Mar 2027, live 1 Jul 2027) | done | `EINVOICING` 2026-07-01, MD 244/2025, 66, 197/2026; readiness, tax.test.ts:258 | - |
| E-invoicing: company and government only, not walk-ins | done | tax.test.ts:258; einvoicing.ts `queue` | - |
| E-invoicing: ask "personal or company invoice?" | being built | features/ordering/bill-dialog.tsx "company" button | Asked only by a button; address and licence fields are on claude/accounts-rest |
| E-invoicing: send through accredited provider | being built | infrastructure/einvoice-provider.ts; tax.test.ts:258 | Test provider only; PINT AE XML is on claude/accounts-rest |
| E-invoicing: supplier e-invoices straight into stock and costs | being built | tax.test.ts:258 receives and lists | Draft supplier bill from an e-invoice is on claude/accounts-rest |
| Fees: Dubai and RAK 7%, hotels and licensed venues | done | `FEE_RULES` DXB 2019-07-01 Decree 27/2019 (unclear), DIFC 2025-01-01, RAK 2021-05-01 Law 3/2021; uae-rules/test/fees.test.ts:10, 21 | Suggested, owner must save it |
| Fees: Sharjah 10%, hotels | done | SHJ 2014-01-01 guidelines; fees.test.ts:10 | - |
| Fees: none for standalone restaurants | done | fees.test.ts:7, 26 | - |
| Fees: set per branch | done | tax.test.ts:66; /settings/charges | - |
| Fees: shown on the bill | done | receipt.tsx `doc.fee`; pages/print/bill; guest/order/bill.tsx | - |
| Fees: monthly statement per authority | done | tax.test.ts:66 (feeStatement); /money/fee-statement | - |
| Consumer: Arabic on the receipt with required details | being built | receipt.tsx (both languages). Cabinet Res. 66/2023 | Arabic option names on print are on claude/accounts-rest |
| Consumer: prices clear before ordering | done | guest/order/checkout.tsx; guest/order/charges.test.ts "names the sum that will be billed..." (D1, D6) | - |
| Consumer: no card surcharge | done | no such field in tax or payments contracts. R1 7.1 | No test, by absence |
| Service charge off by default, warning before on | done | `serviceChargeNeedsWarning` (no date/source field, comment only); tax.test.ts:66; /settings/charges | Rule is not dated |
| Food safety: temperature checks, limits built in | done | safety.ts `CHECK_RULES` (Dubai Food Code; no `validFrom`); compliance.test.ts:183, 301 | Check rules and limits carry no start date |
| Food safety: cleaning, pest, oil checks | done | safety.ts; e2e/compliance.spec.ts:52. Pest 30 days and oil "unclear" | Same: no start date |
| Food safety: delivery checks | done | receiving.ts 2019-01-01, DM Food Code; purchasing.test.ts:88; compliance.test.ts:412 | - |
| Food safety: certified person in charge | done | licences.ts, training; /team/training, /team/rota; apps/api/test/staff-to-compliance.test.ts; e2e/people (training) | Rota warns only if the branch has someone certified; uses the plan, not attendance |
| Food safety: supplier approval | partly | supplier licence expiry alert (purchasing/application/suppliers.ts:175) | No approved status, no block on ordering from a lapsed supplier (R2 FS4) |
| Food safety: traceability | partly | trace.ts; from-supplier-to-books.test.ts:135 | By days, not by recipe |
| Food safety: scheduled checks on a tablet | done | /safety; compliance.test.ts:211; e2e:27 | - |
| Food safety: corrective action required | done | compliance.test.ts:183; e2e:27 | - |
| Food safety: records cannot be back-dated | done | compliance.test.ts:236, 267 | - |
| Food safety: one-screen inspection pack | done | compliance.test.ts:509; e2e:77 | - |
| Food safety: batch recall | done | compliance.test.ts:441; apps/api/test/recall.test.ts; e2e:122 | - |
| Menus Dubai: Arabic and English | done | menu.ts arabic_names 2023-10-14 (reported); catalog.test.ts:124; rules.test.ts:42 | - |
| Menus Dubai: allergens and non-halal marked | done | allergens_marked 2013-01-01 Food Code; rules.test.ts:42, 85 | Pork apart is a warning only |
| Menus Abu Dhabi: calories from 1 Jun 2027 | done | calories 2027-06-01 ADMO; rules.test.ts:68 | - |
| Menus Abu Dhabi: hotel/licensed need healthy options | partly | healthy_option 2026-10-01 DCT Circ. 7/2026; checks.ts warns | No test; warning only; `insideHotel` only, not "tourism licensed"; 50% children's rule absent |
| Menus: cannot publish with missing names or allergens | done | catalog.test.ts:93, 124 | - |
| Menus: calories worked out from recipes | missing | calories typed on the item; none in stock module | All |
| Menus: print-ready menu always available | done | /print/menu; catalog.test.ts:499; e2e/catalog.spec.ts:265 | - |
| Licences: about 30 kinds | done | licences.ts (86 entries, source + confidence each); uae-rules/test/compliance.test.ts:29-73 | Default `validFrom` 2020-01-01 for most, not a researched date |
| Licences: calendar, reminders from 90 days | done | calendar.test.ts:18; compliance.test.ts:105 | - |
| Licences: files attached | done | compliance.test.ts:83, 629 | - |
| Licences: ready list per emirate | done | compliance.test.ts:38; test/compliance.test.ts:44 | - |
| Tourism: permit required before an event is published | done | nightlife/application/events.ts; nightlife.test "is refused while the DJ or event has no permit"; /nights Publish | - |
| Tourism/alcohol: alcohol blocked outside licensed hours | done | serving.ts; ordering.test.ts:686-735 | Hours are what the venue types |
| Tourism: age limits | being built | uae-rules nightlife.ts `doorAge` and its test; pos/door shows the age | Staff judge the age; requiring the ID at the door is on claude/nightlife |
| Alcohol 21+ by default (RAK 18) | being built | `SERVING.alcohol` 21; door 21, RAK 18 only if the owner ticks it | Menu items in RAK still default to 18; alcohol fixed at 21 is on claude/ordering-faults. No `validFrom` |
| Alcohol: none in Sharjah | done | no_alcohol rule; serving.ts; catalog.test.ts:177; compliance.test.ts:549 | `validFrom` 2000-01-01 is a placeholder, no official text |
| Shisha: 18+ | being built | `SERVING.shisha` 18; pos/shisha needs an age tick; nightlife.test "keeps to the seats..." | No prompt when shisha is added to an order; on claude/ordering-faults |
| Shisha: on the premises only | done | serving.ts OFF_PREMISES | - |
| Alcohol/shisha: ID-check prompt | being built | guest phone "ID needed"; pos/door, pos/shisha | No prompt at the till or when accepting; on claude/ordering-faults |
| Alcohol/shisha: ID-check log | done | compliance.test.ts:590; e2e:183; /safety | Manual, not tied to the order |
| Alcohol/shisha: features off where not allowed | done | mayServe; compliance.test.ts:549; ordering.test.ts:686 | - |
| Labour: wages due 1st of next month | done | `WAGE_DUE_RULES` 2026-06-01 MR 340/2026; people.test.ts:406, 535 | - |
| Labour: overtime formulas | done | `LABOUR_RULES` 2022-02-02 DL 33/2021 (reported); pay.test.ts:166 | - |
| Labour: leave formulas | done | pay.test.ts:225, 233; people.test.ts:378 | Parental, bereavement days not in R2 |
| Labour: end of service | done | pay.test.ts:58, 90; people.test.ts:519 | - |
| Labour: outdoor midday rule | done | `OUTDOOR_MIDDAY_BAN` 2005-01-01 (reported); rota.ts; pay.test.ts:288 | Rota warning only |
| Labour: rider rules | partly | licences.ts `rider_permit`, `rider_rules`, `rider_midday`; /drivers; channels/drivers.test (expired licence refused, papers warned) | An expired or missing rider permit does not block dispatch |
| Labour: rota, attendance, payroll, wage file, balance, warnings | done | people.test.ts; e2e/people.spec.ts; `remindWages` | - |
| Plastics: warn on ordering a banned item | done | plastics.ts 2024/2025/2026 MD 380/2022, DXB Res. 124/2023; purchasing.test.ts:81; console purchasing/orders/page.tsx:356 | Only if the ingredient was tagged as that item |
| Privacy: consent for personal data | done | guests privacy.test.ts:248; flows.test.ts:99; dialogs.tsx | Marketing and allergy consent; no general processing notice checked |
| Privacy: allergies as sensitive, separate consent | done | flows.test.ts:99 | - |
| Privacy: erase and export on request | done | privacy.test.ts:118; guest-profile/privacy.tsx | - |
| Privacy: messages only in allowed hours | done | `MARKETING_HOURS` 2019-01-01 TDRA, 2024-08-27 CR 56/2024; inbox.test.ts:671; guests marketing.test.ts:23 | - |
| Privacy: opt-out | done | privacy.test.ts:248; /unsubscribe | - |
| Privacy: data kept in the UAE by default | missing | nothing in deploy/ or config | No region default or statement (venue server keeps data on site) |
| Corporate tax: 9% above AED 375,000 | being built | `CORPORATE_TAX` 2023-06-01; /money/accounts | The test of the 9% case is on claude/accounts-rest |
| Corporate tax: relief to AED 3m until end 2029 | done | corporate-tax.ts; ledger.test.ts:389 | Free-zone exclusion not handled |
| Corporate tax: profit report and working papers | done | /money/accounts CorporateTaxPaper; ledger.test.ts:389 | - |
| Unclear: is Dubai's 7% collected today? | partly | FEE_RULES `ask`, confidence unclear; charges page | Field is pre-filled 7% with "rate is not clear"; the 2026 waiver is never mentioned or asked |
| Unclear: VAT on the fee; fee on service charge | done | `fee_questions` refusal; tax.test.ts:66; e2e/tax.spec.ts:10 | - |
| Unclear: rates in Ajman, Fujairah, UAQ | done | `noDefault`; tax.test.ts:104 | Only hotels get any prompt |

## Venue types (PLAN section 4)

**Does venue type switch features on? No.** `venueTypes` is read only by compliance (licence list, check times, cleaning tasks; `packages/uae-rules/src/licences.ts:1457`, `safety.ts:263-347`), by the midnight rule for shisha cafes (api:compliance/application/serving.ts:56), by the branch form and the company list. No screen, menu entry or endpoint is shown or hidden by it. Alcohol and shisha are gated by the licence switches, not the type.

| Row | Feature | State | Proof | Missing |
|---|---|---|---|---|
| Every venue | till, floor plan, kitchen screens, table QR order+pay, menu, guests+loyalty, reservations, suppliers, stock, recipes, accounting, cash flow, VAT, staff+payroll, compliance | done | e2e specs per module | |
| Every venue | dish library | missing | claude/dishes: packages/dish-library/test | On claude/dishes: library data only, no screen |
| Every venue | reports | done | /reports; till-to-reports.test; e2e/insights | - |
| Every venue | owner's phone view | done | features/insights/dashboard.tsx on home; e2e/insights "an owner sees the day on a phone..." | - |
| Every venue | Arabic and English | done | shared/i18n/texts.test.ts; Arabic e2e runs | |
| Restaurant | courses | done | order screen course/hold/fire; ordering.test "holds a course until it is fired" | |
| Restaurant | seats | done | seat picker; "splits by seat, by item and by amount" | |
| Restaurant | sections | done | /waiter-sections; floor.test | |
| Restaurant | waitlist | done | e2e/reservations "...waiting list" | |
| Restaurant | set menus | done | selling.test "builds a set menu from its steps" | |
| Restaurant | iftar and brunch packages | partly | iftar sittings (reservations.test), set menus | no per-person package, time limit, child price |
| Cafe/bakery | fast counter mode | done | /counter; e2e/payments "sells a coffee for cash" | |
| Cafe/bakery | cup sizes, milk swaps | done | sizes/options; e2e/ordering "one with oat milk" | |
| Cafe/bakery | name on cup | partly | `customerName` on takeaway and kitchen ticket | no cup label; not asked at the counter screen (not verified) |
| Cafe/bakery | stamp card | done | guests flows.test "earns and gives back points and stamps" | |
| Cafe/bakery | sale by weight | partly | grams typed in item sheet (e2e/ordering steak 350 g); claude/segments: pos/weigh, bakery.test | scale is on devices. On claude/segments: weigh-and-sell screen for bakeries, practice scale only |
| Cafe/bakery | pre-orders | being built | takeaway time; shop "for later" (guest.test "keeps a later order from the kitchen"); on branch claude/segments: console/bakery; bakery.test; e2e/segments.spec.ts | Not yet joined. Bakeries only |
| Bar | open tabs with card held | partly | pos/bar; nightlife.test "opens by name or card..."; e2e/nightlife | The hold is a typed approval code; no terminal |
| Bar | pours in ml | done | recipes in ml | |
| Bar | open-bottle counting | done | `bottleQty` in count page (stock/count/page.tsx:207) | no test found that names it |
| Bar | happy hour | done | catalog.test "happy hour only while it is on" | |
| Bar | repeat round | done | order dialog; ordering.test "repeats the last round unsent" | |
| Bar | ID log | done | /safety ID check; compliance.test "logs ID checks" | |
| Nightclub | guest list, door check-in and headcount, VIP tables, minimum spend meter, bottle packages, entry charge, promoter commission | being built | pos/door, pos/vip, /nights; nightlife.test; e2e/nightlife | Bottle packages on claude/nightlife. Early shortfall charge overcharges (audit-2) |
| Nightclub | trading day ends after midnight | done | branch closing hour; till.test "keeps a trading day together past midnight" | |
| Shisha | flavours, coal rounds, session time, seat limit per permit | done | pos/shisha; nightlife.test "keeps to the seats of the permit..."; e2e/nightlife | - |
| Cloud kitchen | several brands from one kitchen | partly | brands and per-brand menus; brand on packing bags (segments/counter.test) | Brand not on the kitchen ticket |
| Cloud kitchen | delivery apps in one queue | partly | pos/apps; channels/orders.test; e2e/channels | Practice driver and typed orders only; no real app connected |
| Cloud kitchen | packing station | missing | | |
| Hotel/beach | room charge | being built | on branch claude/segments: pos/room, console/hotel; hotel.test; e2e/segments.spec.ts | Not yet joined. No real hotel system link |
| Hotel/beach | hotel fees | done | fee settings, `insideHotel`; tax.test | |
| Hotel/beach | day passes | being built | prepaid "pass" in guests value.ts; on branch claude/segments: console/beach; hotel.test | Not yet joined |
| Hotel/beach | sunbed map | being built | `sunbed` table kind on the floor plan; on branch claude/segments: console/beach; hotel.test "sells a sunbed once..."; e2e/segments.spec.ts | Not yet joined |
| Catering/food truck | quotes | being built | on branch claude/segments: console/catering, print/quote; catering.test; e2e/segments.spec.ts | Not yet joined |
| Catering/food truck | deposits | being built | /deposits; payments.test "are taken before and pay the bill later"; on branch claude/segments: console/catering-event; catering.test | Not yet joined |
| Catering/food truck | event pick lists | being built | on branch claude/segments: console/catering-event plan lists; application/catering.ts planFromQuote | Not yet joined |
| Catering/food truck | pop-up branch for a day | missing | only ordinary "add branch" | |
| Groups | central menu | done | one menu for chosen branches, branch prices | |
| Groups | central kitchen | partly | transfers and requested totals (stock) | no production plan, no transfer price |
| Groups | transfers | done | stock two-servers "moves stock ... and back" | |
| Groups | royalty | missing | | |
| Groups | branch comparison | partly | /reports branches | No test compares two trading branches |
| Controls | manager PIN for voids and discounts | done | ordering.test "needs a manager after sending"; e2e/ordering | |
| Controls | blind cash count | done | till.test "is counted blind" | |
| Controls | log of every drawer opening | done | devices `openDrawer` logs each reason; devices.test "prints the invoice, opens the drawer with a log entry..."; /shift | A drawer opened with its key is not seen |
| Controls | no deleting | done | ledger.test "cannot be unbalanced or changed"; invoice.test | |
| Controls | patterns flagged (voids after bill, repeated reprints) | done | home and alerts; till-to-reports.test "shows sales, profit and what needs attention", "told each thing once"; e2e/insights | - |
| Setup 1 | name, emirate, type, hotel or not, licence and tax numbers | partly | sign-up; /setup business step (licence number, TRN); e2e/setup | The guide does not ask whether the venue is inside a hotel |
| Setup 2 | fills in fees, roles, tables, licence calendar, food checks | done | /setup charges and tables steps; automatic licences and checks; e2e/setup | - |
| Setup 3 | menu: Dish Library, import, or type | partly | Excel import, typing; claude/setup: setup.test; claude/dishes: library test | Dish Library; import from old system. On claude/setup: imports on the server only; on claude/dishes: library data only |
| Setup 4 | print table QR cards | done | e2e/floor | |
| Setup 5 | connect printer, drawer, terminal | partly | /printers; e2e/devices (printer, drawer) | Only a test terminal; no real hardware |
| Setup 6 | practise mode, then go live | done | pos/practice, /setup; ordering/practice.test; e2e/setup | - |
| Setup note | suppliers, recipes, accounting added later | done | stock.test "leaves a cafe without recipes completely alone"; ordering.test "needs no setup" | |

## The ten most important gaps for a venue that wants to open tomorrow

In order. "Reproduced" means it was run; the others were found by reading the code.

1. **There is nothing to open on.** `main` does not hold the till, the kitchen, stock or the books, nothing is hosted, and a venue's own server cannot be installed without internet (`deploy/compose.yaml` needs an image `docs/INSTALL.md` does not ship). Why: without a running, released system none of the rest matters.
2. **Nothing prints, no drawer opens, no card terminal gets the amount.** On `claude/devices` printing and the drawer exist, but no call from the till to the receipt printer or terminal was found. Why: a counter cannot serve a queue without a receipt and a drawer.
3. **Allergy warnings can be lost.** Moving or merging tables drops the table's allergies and a nut dish is then accepted (reproduced); a ticket with an allergy can be made ready line by line without "I saw the allergy" (reproduced); the "Guests, allergies and notes" window can save old data over a newer allergy. Why: someone can be harmed.
4. **Pre-orders can disappear.** A ticket sent more than 18 hours before it is due never shows on the kitchen screen (reproduced with an order two days ahead), and no staff screen shows when a pre-order is due. Why: a paid-for order is not cooked.
5. **Money and legal figures go wrong.** Gift cards and store credit take no money and book no liability; prepaid passes cannot be used; the till's company form has no address, so an invoice over AED 10,000 with a TRN is refused; every guest ordering by code at a VAT-registered venue is told "5% VAT is added" on prices that include it (reproduced). Why: wrong books and wrong statements to guests from the first day.
6. **A non-technical owner cannot set it up alone.** No setup guide, sample menu, dish library or practice mode on the checked branch (work on `claude/setup` and `claude/dishes`), and no password reset. Why: the first order never gets taken without help, and a forgotten password locks the owner out.
7. **The owner sees nothing.** The home page is a greeting; no sales by hour, item, category or channel, no voids report, no daily summary (work on `claude/insights`). Why: it is the reason an owner buys.
8. **No ID prompt for alcohol or shisha** when staff add them; only a log someone has to remember. Why: licence and legal risk in bars and shisha cafés.
9. **No delivery app can connect.** Only a pretend app and typing by hand, and that is on `claude/delivery`. Why: many venues take a large share of sales there.
10. **Bars, clubs and shisha cafés get nothing of their own** on the checked branch: no tab with a held card, door list, cover charge, minimum spend or shisha session, and the venue type switches nothing on (work on `claude/nightlife`). Why: these venue types cannot run a night.

## Contradictions between the texts, the glossary and the screens

| # | One says | The other says |
| --- | --- | --- |
| 1 | `GLOSSARY.md` and PLAN section 4: the venue type decides which features are switched on | It only shapes licence lists, check times and cleaning tasks |
| 2 | `GLOSSARY.md`: avoid "Bill" for a Check, "Receipt" for a Tax Invoice | Screens say "Bill", "Split the bill", "Print receipt" |
| 3 | `GLOSSARY.md`: avoid "dish" for Menu Item | Screens say "dish" (stock, reservations) |
| 4 | `GLOSSARY.md`: avoid "Booking" and "Chat" in code and tables | Table `inbox.booking`, `BookingRules`, `inbox/domain/chat.ts` |
| 5 | `GLOSSARY.md`: "Aggregator" | Screens say "Delivery app" |
| 6 | `GLOSSARY.md` defines Tab (with a held card) and Minimum Spend | Neither exists |
| 7 | Reservation settings: "Taking the money is not part of this screen yet" | The guest booking page announces "Deposit requested" |
| 8 | `docs/modules/purchasing.md`: suggests the cheapest supplier | Fixed on claude/supply-rest: cheapest per unit, and the screen says why |
| 9 | `docs/INSTALL.md`: a version that cannot start leaves the old one running | `deploy/update.sh` goes back only when the database step fails |
| 10 | `docs/modules/ordering.md`: the guest page answers on venue Wi-Fi without internet | Table cards carry the cloud address |
| 11 | `docs/modules/reservations.md` "Open": ordering at the table code is not built | It is built |
| 12 | Guests' campaign page: sending from the system comes later | The inbox sends campaigns |
| 13 | `CLAUDE.md`: every legal number has a start date and source | VAT rate, food-safety limits, serving and drinking age do not |
| 14 | `docs/research/02`: keep drinking age 21 until the RAK circular is seen | An alcohol item in a RAK company gets minimum age 18 |

## Screens that promise something that does not exist

| Screen | Promise | Truth |
| --- | --- | --- |
| Menu item, picture | "Pick from the dish library (coming soon)" | No library on this branch |
| Till settings | Card terminal "Connected: the till sends the amount" | No terminal driver on this branch |
| Stations | A printer's address "for ticket printing" | Nothing prints on this branch |
| Gift cards and passes | Passes can be issued, "paid for in advance" | A pass cannot be used and no payment is taken |
| Guest campaigns | Channel "Email" | Nothing sends email |
| Supplier e-invoices | "Invoices your suppliers send through the network arrive here" | They arrive and stop; no bill, no stock |
| Branch settings | Status "Paused" | Nothing reads it: the branch keeps selling |
| Devices | Device kind "Door and entry" | No door screen on this branch |
| Branch, venue features | "age checks and alcohol reports" | No alcohol report, no age prompt |
| Guest booking page | "Deposit requested" and a no-show fee | No way to pay it; no fee is charged |
| Guest code ordering | "5% VAT is added" | Prices already include VAT |
