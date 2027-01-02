# Is everything there? MubinFlow F&B against its promises

Checked on 2 January 2027 against `claude/stage-2` (commit 7edd9f8). Later in the night more branches were pushed; they were read in a second pass and show as `being built`, or as "On claude/…" in the last column. They were still moving, so their rows can be out of date. The operator's rows (7.24.7, 7.24.8, 7.24.13, 7.24.14, 7.25.6 to 7.25.8 and request 23) were read again on `claude/operator`. Proof was read; of the tests, only those on `claude/stage-2` at 7edd9f8 were run (lint clean, 794 unit and database tests and 78 browser tests passed). The report, with the ten gaps that matter most, is [build/reports/audit.md](build/reports/audit.md).

Rows 7.7 and 7.8 were brought up to date after `claude/guest-rest`; their proof names that branch's tests.

**States.** `done`: works from the screen to the database and a named test proves it. `partly`: some of it is there. `missing`: nothing usable. `being built`: on another branch, not joined yet.

**`done` is not the project's "done".** `main` is at 89b3863, 123 commits behind the branch checked. Under `CLAUDE.md` nothing that is only on `claude/stage-2` counts as done until it is merged with every check green.

The rows of 7.13 and its counts were updated later by the nightlife package, on `claude/nightlife`; "done" there means on that branch.

In the tables, `api:` is `apps/api/src/modules/`, `web:` is `apps/web/src/`, `guest:` is `apps/web/src/pages/guest/order/`, `o.test` is `ordering/ordering.test.ts`, and `D:`, `del:` and `wt-delivery` or `wt-devices` mean a file on that branch. "Fault N" refers to the numbered faults of the same chapter group in the report.

## Count per chapter

| Chapter | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| 7.1 POS and order taking | 17 | 15 | 2 | 0 | 0 |
| 7.2 Tables and floor service | 13 | 12 | 1 | 0 | 0 |
| 7.3 Bills, payments and tips | 16 | 14 | 2 | 0 | 0 |
| 7.4 Menu, pricing and images | 14 | 11 | 3 | 0 | 0 |
| 7.5 Controls, approvals and cash | 11 | 10 | 1 | 0 | 0 |
| 7.6 Kitchen and bar production | 12 | 11 | 1 | 0 | 0 |
| 7.7 QR ordering and payment at the table | 13 | 11 | 2 | 0 | 0 |
| 7.8 Own online ordering, kiosk and phone | 8 | 2 | 6 | 0 | 0 |
| 7.9 Delivery aggregators | 9 | 6 | 3 | 0 | 0 |
| 7.10 Own delivery and drivers | 5 | 4 | 1 | 0 | 0 |
| 7.11 Reservations, waitlist and events | 9 | 7 | 2 | 0 | 0 |
| 7.12 Guests, regulars, loyalty and marketing | 14 | 12 | 2 | 0 | 0 |
| 7.13 Bars, lounges and nightclubs | 18 | 17 | 1 | 0 | 0 |
| 7.14 Inventory | 15 | 14 | 1 | 0 | 0 |
| 7.15 Recipes, costing and menu engineering | 13 | 13 | 0 | 0 | 0 |
| 7.16 Purchasing and suppliers | 13 | 11 | 2 | 0 | 0 |
| 7.17 Multi-branch, multi-brand, central kitchen and franchise | 9 | 9 | 0 | 0 | 0 |
| 7.18 Accounting, cash flow and tax | 14 | 12 | 2 | 0 | 0 |
| 7.19 Staff, rota and payroll | 11 | 11 | 0 | 0 | 0 |
| 7.20 Compliance and food safety hooks | 11 | 10 | 0 | 1 | 0 |
| 7.21 Reporting, alerts and AI | 11 | 11 | 0 | 0 | 0 |
| 7.22 Segment packs | 8 | 6 | 2 | 0 | 0 |
| 7.23 Hardware | 9 | 2 | 7 | 0 | 0 |
| 7.24 Platform, offline, self-hosting and security | 16 | 14 | 2 | 0 | 0 |
| 7.25 Onboarding, migration and commercial | 9 | 8 | 1 | 0 | 0 |
| **Total** | 298 | 253 | 44 | 1 | 0 |

| Tag | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| Must | 122 | 106 | 16 | 0 | 0 |
| Should | 148 | 125 | 23 | 0 | 0 |
| Differentiator | 28 | 22 | 5 | 1 | 0 |

| Other promises | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| Customer requests (PLAN section 2) | 42 | 30 | 12 | 0 | 0 |
| Authority rules (PLAN section 3) | 73 | 62 | 11 | 0 | 0 |
| Venue type features (PLAN section 4) | 54 | 46 | 8 | 0 | 0 |

## 7.1 POS and order taking

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.1.1 | M | Order types | done | web:pages/pos/tables; contracts shared/fields CHANNELS; o.test 227 (pre-order); api:ordering/guest.test.ts 656; api:ordering/handover.test.ts; e2e/ordering "a curbside order shows the car" | Curbside and drive-thru are a takeaway with a car, switched on in the order rules. Staff enter them; guests cannot choose them on their phone |
| 7.1.2 | M | Product grid, search, favourites, barcode | done | console/order-rules "Favourites on the order screen"; e2e/ordering "favourites come first"; features/devices/use-scanner.ts; e2e/devices "a weight label is printed and read back" | Favourites are the branch's, not each person's |
| 7.1.3 | M | Modifiers | done | web:features/ordering/item-sheet.tsx; api:ordering/nested-options.test.ts (options inside options, one level; on the side); packages/core/test/options.test.ts; e2e/ordering "an option asks its own question at the till" | One level of nesting. Delivery apps send no inner answers |
| 7.1.4 | M | Kitchen notes, allergy as separate flag | done | item-sheet note; order allergies; o.test 289; e2e/ordering.spec.ts (waiter test) | See faults 2-4 |
| 7.1.5 | M | Combos with choices, upcharges, modifiers inside | done | item-sheet comboSteps; api:catalog/selling.test.ts 46; o.test 159 | |
| 7.1.6 | M | Open price and sale by weight | done | item-sheet (grams, price); api:ordering/floor-service.test.ts; catalog/selling.test.ts 32; e2e/ordering (350 g); devices ScaleButton | Waits for a real scale to try it on |
| 7.1.7 | M | Hold, park, recall; reorder last order | done | e2e/ordering "a table order is saved without sending" and "a counter sale is held and picked up again"; api:ordering/floor-service.test.ts (a regular's usual); ordering/unsent.test.ts | Typed and neither saved nor sent stays on that device, and other screens say whose and how many |
| 7.1.8 | M | 86 from till or kitchen, syncs to QR, web, apps | partly | web:pages/pos/sold-out, also from the kitchen screen's top bar (e2e/ordering); guest.test.ts:256; channels/two-servers.test.ts:72 | Waits for accounts with the delivery apps: only the practice app has been told |
| 7.1.9 | M | Countdown stock | done | catalog takePortions; portions left on the order screen (web:features/ordering/menu-pane.tsx); e2e/ordering "portions left show" | - |
| 7.1.10 | M | Correct unsent item without a void | done | basket edit/remove; o.test 372 | Server-side drafts can only be removed, not edited (`changeLine` has no screen) |
| 7.1.11 | M | Future orders with deposit and release time | done | "Wanted at" and release lead time (order rules); a deposit tied to the order: api:ordering/order-deposit.test.ts, e2e/ordering "a deposit is taken for an order"; bakery advance orders (bakery.test) | Staff take the deposit; a guest's phone pays the whole bill instead. A cancelled order's deposit stays on /pos/deposits until given back |
| 7.1.12 | S | Guest count and source | done | order-dialogs DetailsForm covers; channel on every order; o.test 766; guest.test.ts 656 | Covers not asked when seating |
| 7.1.13 | S | Training mode | done | web:pages/pos/practice; ordering/practice.test.ts; test/practice-evening.test.ts; e2e/setup.spec.ts, e2e/opening.spec.ts | |
| 7.1.14 | S | Fast user switch PIN, card, fingerprint | partly | pos-header "Switch person"; a shared screen signs out when left (Order rules; e2e/ordering "a left screen signs out"); identity.test.ts 152 | Card and fingerprint wait for reader hardware |
| 7.1.15 | S | Upsell prompts | done | catalog/upsells.test.ts; features/ordering/suggest.test.ts; e2e/payments.spec.ts; Menu, Suggestions | Till and order screen only, not the guest's phone. No sales figure for what was taken up |
| 7.1.16 | S | Repeat round | done | order-dialogs "Repeat the last round"; o.test 636 | See fault 7 |
| 7.1.17 | D | Voice or natural language entry | done | Typed or spoken at the counter in English or Arabic, shown before adding; part names are asked, allergy words left to staff (core/order-words.ts, e2e/till-words.spec.ts) | At the counter only, not the waiter’s screen; speech only where the browser offers it |

## 7.2 Tables and floor service

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.2.1 | M | Floor-plan editor, many areas | done | web:pages/console/floor, widgets/floor-plan; api:floor/floor.test.ts 47; e2e/floor.spec.ts 8 | |
| 7.2.2 | M | Live table states | done | web:pages/pos/tables (free, seated, ordered, food ready, served, bill asked, to clear); api:ordering/floor-service.test.ts | "Paid" shows as "to clear" |
| 7.2.3 | M | Seat numbers on items | done | order-screen seat select; o.test 484 (split by seat) | Optional; guest phones set none |
| 7.2.4 | M | Courses: hold, fire, timer, rush, fire all | done | order-screen hold, fire, fire in 10 minutes, fire all, rush; api:ordering/floor-service.test.ts; e2e/ordering "held courses are fired and rushed" | - |
| 7.2.5 | M | Transfer table, items, seat, server; merge, unmerge | done | order-dialogs Tables/Move/Waiter; a sent dish's seat can be changed; allergies travel with a merge; api:ordering/allergies.test.ts, floor-service.test.ts | - |
| 7.2.6 | M | Move items to an empty table | done | MoveForm; orders.ts moveLines; o.test 616 | |
| 7.2.7 | M | Table lock | done | ctx.lock per table; a note that is behind is refused and allergies are only added or removed by name; api:ordering/allergies.test.ts | No "somebody is in this table" sign |
| 7.2.8 | M | Handheld waiter app | done | responsive web + manifest; e2e/ordering.spec.ts:42 (390 px); public/sw.js, e2e/devices.spec.ts:207 | Without a connection it keeps the open order but cannot send it |
| 7.2.9 | S | Sections, waiter assignment, covers, turn times | done | console/sections; "My tables" on the till; covers; average table time in the reservations report; floor.test.ts 138 | - |
| 7.2.10 | S | Call-waiter and bill alerts to handhelds | done | call bell with sound on every till screen; push to phones with its own words and switch; api:ordering/busy-floor.test.ts; guest.test.ts 403 | Push needs https; not tried on a real phone |
| 7.2.11 | S | Service charge per area or party size | partly | api:tax/application/fee-profile.ts (per channel); tax.test.ts 66 | Waits for a lawyer's answer on who may charge it at all (research 01, 3.4) before rules by area or party size |
| 7.2.12 | S | Table time limits | done | Order rules "Mark long stays"; "Table needed again at" per table, taken from the booking; api:ordering/busy-floor.test.ts | - |
| 7.2.13 | D | Pace alerts | done | alerts for a table that has not ordered, waits for food or for its bill; api:ordering/waiting.test.ts, busy-floor.test.ts | The food alert needs the kitchen screen to be in use |

## 7.3 Bills, payments and tips

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.3.1 | M | Split by seat, item, equal, amount, %; share item | done | web:features/ordering/split-bill.tsx; o.test 456, 484; e2e/ordering.spec "split by percent" (EN, AR) | |
| 7.3.2 | M | Multiple tenders, part payments | done | web:pages/pos/pay; till.test 159; e2e/payments.spec.ts 73 | |
| 7.3.3 | M | Cash, card, wallets, integrated terminal | partly | pos/pay; till.test; test/cash-to-drawer.test "pays the bill when the terminal approves, and prints the receipt"; online: 17 payment companies in payments/infrastructure/gateways, payments/contract.test.ts, e2e/payment-companies.spec.ts | Only a test terminal: the N-Genius terminal driver refuses. Wallets only via a stand-alone terminal or a company's hosted page. No company tried with a real account (build/reports/pay-online.md) |
| 7.3.4 | M | Refunds full, partial, by item, same method | done | web:pages/pos/refund; till.test 288-360; e2e payments 73 | Online refunds never run against a live gateway |
| 7.3.5 | M | Re-open closed bill with audit | done | payments/reopen.test.ts; e2e/payments.spec.ts: a manager's right or PIN and a reason; credit note, then a new invoice | Not for delivery app bills, or a bill money was already given back from. Till only |
| 7.3.6 | M | Pro-forma bill; reprints marked copy | done | web:pages/print/bill (no tax number, "not a tax invoice" in both languages); o.test 575; e2e ordering (split test) | Item names follow the screen language |
| 7.3.7 | M | Tips on card and cash; adjust after authorisation | done | pos/pay tip buttons; pos/shift card slips; payments/tips.test.ts; e2e/payments.spec "card slip" (EN, AR) | Stand-alone terminals only: an online payment company cannot be asked to capture more |
| 7.3.8 | M | Full tax invoice with TRN, also after payment | done | bill-dialog "Invoice for a company"; web:features/tax/invoice-panel.tsx; tax.test.ts 112; e2e/tax.spec.ts 66 | After payment only from the back office, not the till. Over AED 10,000 the till takes the company address before any money (payments/company-bill.test.ts; e2e/payments.spec.ts) |
| 7.3.9 | M | Cash rounding | done | till settings coin; till.test 73 | |
| 7.3.10 | S | Tip pooling by role or hours | done | web:pages/console/team/payroll/rules.tsx; api:people/domain/share.ts; people.test.ts ~554; domain/pay.test.ts 334 | "Role" is points per person |
| 7.3.11 | S | House accounts, corporate credit, staff meals, owner, room | done | pos/pay house account (chosen from the list), staff meal, owner, room; payments/on-account.test.ts; e2e/payments.spec "typed name" (EN, AR) | |
| 7.3.12 | S | Deposits as liability | done | pos/deposits; till.test 376; api:ledger/domain/posting.test.ts 122 | |
| 7.3.13 | S | WhatsApp payment links, Aani, BNPL | partly | Links: features/payments/pay-link.tsx (bill, deposit, house account; code, WhatsApp or SMS; ends, withdrawn, never twice); payments/links.test.ts; e2e/pay-links.spec.ts (EN, AR). Phone orders as before. Aani, Tabby, Tamara beside the card company | Never tried with a real message or payment company. The link page offers Aani, Tabby and Tamara too where connected (links.test) |
| 7.3.14 | S | Multi-currency cash | done | payments/foreign.test.ts; e2e/payments.spec.ts; Money, Till | Owner's own rates, notes only, change in AED. Not for deposits, and refunds go back in AED. Not on the printed receipt |
| 7.3.15 | S | Chargeback log with evidence | done | payments/chargeback.test.ts; e2e/payments.spec.ts; Money, Chargebacks | Typed in by a person: no feed from a card company. Disputed money cannot be refunded too |
| 7.3.16 | D | Acquirer choice | done | stand-alone terminal of any bank (till.test 159-200); own Ziina/Stripe keys (gateways.test.ts) | Gateways never run live |

## 7.4 Menu, pricing and images

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.4.1 | M | Categories, sizes, variants, modifiers, day/time availability | done | apps/api/test/menu-to-bill.test.ts (breakfast menu); console/menu-builder, menu-options; e2e/catalog.spec.ts | - |
| 7.4.2 | M | Arabic and English names, descriptions, receipts, tickets | done | publish refused without Arabic (catalog.test.ts); receipts, printed tickets, the kitchen screen and the pro-forma bill carry both (devices domain test; apps/api/test/bilingual-papers.test.ts; e2e/kitchen-help "carry both languages") | The second language is there when the menu has it |
| 7.4.3 | M | Price lists per channel, branch, area, customer group | done | price rules by channel, branch, floor area and guest group; menu-to-bill.test.ts | - |
| 7.4.4 | M | Happy hour with cut-off for open orders | done | menu-to-bill.test.ts (cut-off, repeat round); till shows "until" | - |
| 7.4.5 | M | Allergen, diet, halal, alcohol, pork, calories | done | halal label refused on pork or alcohol (catalog domain/rules.test.ts); allergens, diets, calories | - |
| 7.4.6 | M | Scheduled menu changes, bulk edits | done | menu-history.test.ts; e2e/catalog.spec.ts "several dishes change at once"; /menu/items | - |
| 7.4.7 | M | Photo upload with auto-crop per channel | done | one photo, cut when asked for around what draws the eye: square in lists, wide on the dish sheet, 4:3 in the menu given to delivery apps (`/api/files/:id?crop=`); apps/api/test/picture-crops.test.ts; e2e/library.spec.ts "an owner adds their own photos" | The 4:3 shape for delivery apps is an assumption: check each app's rules when its account is opened. No preview of the shapes in the editor |
| 7.4.8 | S | Seasonal menus, brunch, buffet, child price | done | menu schedules; package per head (catalog domain/promotions.test.ts); buffet adult and child price | Buffet counter only where its pack is on |
| 7.4.9 | S | Draft, preview, approve, publish, history, rollback | done | menu-history.test.ts; e2e/catalog.spec.ts (what changed, go back); publish permission with PIN approval | Changes to a live menu show at once; a version is the way back, not a draft |
| 7.4.10 | S | Promotions: BOGO, coupons, bundles, caps, stacking | done | catalog domain/promotions.test.ts; apps/api/test/offer-to-bill.test.ts; e2e/ordering.spec.ts "an offer on the order" | Caps are counted per server |
| 7.4.11 | S | Image library with provenance | partly | origin own/licensed/ai with provider, model, style and source kept; api:library (511 dishes, fetched photos and the seller's approved pictures); library/pictures.test.ts; library/make-pictures.test.ts; channels/orders.test.ts "gets no made picture and no photo that needs a credit" | The library holds no picture yet: the seller runs scripts/library-make-pictures.ts with a key, or photos are fetched |
| 7.4.12 | D | AI illustration, blocked from apps | partly | Menu, Pictures by computer: fal.ai or Google, one house style, 2–4 proposals, whole menu, cost shown first, monthly limit, improve own photo; private until approved; marked for guests; never to delivery apps; catalog/made-pictures.test.ts; e2e/made-pictures.spec.ts | No call has reached a real service: docs/modules/library.md says how to try with a key |
| 7.4.13 | D | Menu import from photo, PDF, spreadsheet | done | console/menu-import: spreadsheet, pasted text, or a photo or PDF read by the company's language model and added dish by dish once a person has ticked it; api:catalog/menu-reading.test.ts; e2e/ai.spec.ts, catalog.spec.ts | No call has reached a real provider, so how well real menus are read is not known |
| 7.4.14 | D | AI translation with approval, extra languages | partly | Menu, Menu languages: Russian, Hindi, Urdu, Tagalog and Chinese names and descriptions, typed, imported or drafted by the company's language model, shown to guests only after a person approves and only while the English is unchanged; allergens and warnings from a fixed list with the English beside it; catalog/translations.test.ts, translations-model.test.ts; guest translate.test.ts; e2e/translations.spec.ts, ai.spec.ts | No call has reached a real provider. Page texts around the menu stay English. The fixed list was not checked by native speakers. Combo step names are not translated |

## 7.5 Controls, approvals and cash

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.5.1 | M | Permissions to actions and amounts | done | web:features/identity/role-dialog.tsx; identity.test.ts 103, 115; o.test 409; refund and pay-out limits on console/money-till, api:payments/limits.test.ts | |
| 7.5.2 | M | Void/discount/comp/refund/price override approval by PIN, card, push | partly | web:app/approval-provider.tsx: a manager's PIN at the screen, or "Ask a manager on their phone" (notice, /approvals); price change with its own permission; identity/approval-requests.test.ts; identity.test.ts; e2e/approvals.spec.ts | No approval by card: sign-in cards are kept from standing in for a manager on purpose (a card can be lent or copied). On a venue's own server the manager must be able to reach it |
| 7.5.3 | M | Mandatory reasons; void vs waste | done | order-dialogs ReasonField, MadeField; o.test 337, 868; api:stock/stock.test.ts 191 | |
| 7.5.4 | M | Shift, float, paid-in/out, safe drop | done | web:pages/pos/shift; till.test 203, 258; e2e payments 32 | |
| 7.5.5 | M | Blind cash close | done | shift.ts (expected hidden until closed); till.test 203; e2e payments 32 | Recount allowed after seeing the difference (logged) |
| 7.5.6 | M | X and Z reports; business day past midnight | done | pos/shift, console/money-shifts; till.test 203, 274; o.test 101 | Cashier needs manager approval for the X report |
| 7.5.7 | M | No-sale drawer log | done | pos/shift; test/cash-to-drawer.test "follows a cash sale to the opened drawer and the printed receipt"; e2e payments (no sale) | Drawer opens and is logged. Never on real hardware |
| 7.5.8 | M | Immutable audit log | done | platform.refuse_change trigger; console/activity; identity.test.ts 206 | |
| 7.5.9 | S | Bank deposit tracking, petty cash | done | drawer "Take to bank" books the bank (till.test); each deposit waits for its slip on /money/shifts, with number and picture (till.test "waits for the bank slip"; e2e/payments "waits for its slip"); petty cash as expenses (ledger/two-servers.test.ts) | Not matched against the bank statement by itself |
| 7.5.10 | S | Report access by date range and branch | done | roles per branch (identity.test.ts); per person "how far back they may look", refused on any older dated list or report (identity/report-days.test.ts; platform/history-limit.test.ts; e2e/identity "how far back") | Lists with no date of their own, such as a search by number, are not limited |
| 7.5.11 | D | Fraud signals | done | console/home "attention"; alert rules for void after bill, high voids, reprints and many discounts by one person in a day; insights/alerts.test.ts "fraud signals on bills", and the void rules there; e2e/insights.spec.ts | Rules with fixed figures, not learned patterns |

## 7.6 Kitchen and bar production

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.6.1 | M | KDS stations, bump, recall, timers, colour ageing | done | web:pages/pos/kitchen, ticket-card.tsx; o.test 159, 239, 266; e2e ordering | Colour changes only at "preparing" and "late". See fault 1 |
| 7.6.2 | M | Printer routing | done | devices.test "sends each dish to the printer of its area, once"; test/from-till-to-paper.test | By station, area, order type, till; not by single item or category. Never on real hardware |
| 7.6.3 | M | Backup printer, failed-print alert | done | devices.test (spare printer, problem list); e2e/devices.spec "a printer that fails is shown on the till, and the page prints when it is back" | Never on real hardware |
| 7.6.4 | M | Expeditor with all-day counts | done | kitchen "All stations", "All day", ready to hand out; api:ordering/floor-service.test.ts | - |
| 7.6.5 | M | Modifier and cancellation tickets | done | devices.test (change and cancellation slips); KDS "Cancelled" (e2e ordering) | Never on real hardware |
| 7.6.6 | M | Mixed printer and KDS; Arabic on both | done | devices domain test (Arabic drawn as pictures); KDS e2e ordering | Never on real hardware: letter shapes seen on screen only |
| 7.6.7 | S | Order-ready screen, pickup shelf | done | web:pages/guest/pickup; o.test 956; e2e ordering (stations test) | |
| 7.6.8 | S | Prep targets, throttling | partly | dish prep minutes; "busy kitchen" by hand or from a set number of tickets (Order rules); api:ordering/busy-floor.test.ts | Delivery apps are slowed by hand; automatic waits for their accounts |
| 7.6.9 | S | Recipe and plating card on KDS | done | Kitchen screen, one tap on the dish (off until switched on under Order rules): amounts for the size and options ordered, steps, picture, allergens, the ticket's allergy warning on top; ordering/kitchen-help.test.ts "the recipe card"; e2e/kitchen-help.spec.ts (English and Arabic) | The dish picture is the plating picture; there is no separate one |
| 7.6.10 | S | Sync cooking | done | Off until switched on under Order rules: each dish of a ticket says when to start it, from the item's preparation minutes; ordering/domain/kitchen.test.ts; ordering/kitchen-help.test.ts "cooking so that a ticket is ready together"; e2e/kitchen-help.spec.ts (English and Arabic) | Within one ticket (one station and course), not across stations |
| 7.6.11 | S | Packaging check and bag label | done | Off until switched on under Order rules: takeaway and delivery orders are ticked item by item with cutlery, napkins and sauces before they can be handed over, also from a delivery app or driver; one label for each bag with number, name, channel, "1 of 2" and allergies, on the label printer or from the browser; ordering/kitchen-help.test.ts "the bag of a takeaway order"; e2e/kitchen-help.spec.ts (English and Arabic) | Never tried on a real label printer. The cloud kitchen pack has its own packing screen; use one or the other |
| 7.6.12 | D | Allergy ticket needs chef acknowledgement | done | the ticket does not move until the allergy is seen, and who saw it is kept; api:ordering/allergies.test.ts; e2e/ordering | - |

## 7.7 QR ordering and payment at the table

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.7.1 | M | QR per table, seat, room, sunbed; branded cards | done | print/table-cards: brand logo and colour band, "Table", "Bar seat", "VIP table", "Sunbed" or "Room" in both languages; e2e/floor.spec.ts; floor.test.ts | Seats are bar seats; a single chair at a table has no card of its own |
| 7.7.2 | M | Signed or rotating table token | done | random code on the table row, replaced with "New code"; Guest ordering settings: "A waiter confirms the first order", "Staff open the table first" or a code of the day; api:ordering/table-check.test.ts, guest.test.ts | No signature: it would not stop a photographed card, these checks do. The usual setting is still "Nothing"; the waiter check is the one to suggest to a venue |
| 7.7.3 | M | View, order, pay only or order-and-pay per area | done | GuestMode `look/order/pay/pay_only`; web:pages/console/guest-ordering; guest.test.ts ("an area where guests only pay"); e2e/guest-rest.spec.ts (pay only, Arabic) | |
| 7.7.4 | M | No app; old phones; Arabic RTL | partly | guest entry built for Chrome 90 and Safari 15.4: newer syntax rewritten, stylesheet without cascade layers and with a fallback for dvh (apps/web/src/shared/lib/old-css.test.ts; e2e/guest-ordering "a phone from before cascade layers"); no newer JavaScript calls in the guest files; Arabic journeys | Waits for a try on a real old phone: none can be run here. iOS before 15.4 is not supported. The booking and tracking pages share the office stylesheet and were not changed |
| 7.7.5 | M | Orders join the waiter's table bill | done | api:ordering/application/guest/send.ts; guest.test.ts:79,199; e2e/guest-ordering.spec.ts:34 | |
| 7.7.6 | M | Split, tip, pay from phone; receipt by email or WhatsApp | partly | guest:bill.tsx; guest/pay.ts; guest/receipt.ts; guest/receipt-email.ts; apps/api/test/receipt-by-message.test.ts, receipt-by-email.test.ts; e2e/guest-rest.spec.ts; paying from the phone goes to the venue's own company: payments/contract.test.ts | WhatsApp, SMS and payment companies never tried for real |
| 7.7.7 | M | Waiter confirmation for first orders or alcohol | done | ordering/application/guest-orders.ts:119; web:pages/console/order-rules:86; `acceptGuestLines` in web:features/ordering/order-screen.tsx:181; guest.test.ts:214,228 | Alcohol always waits; the other switch holds all guest orders (no "first order only") |
| 7.7.8 | M | No hidden diner fee; charges shown before payment | done | guest:checkout.tsx, charges.ts (the sum with charges); charges.test.ts; guest.test.ts (delivery fee) | |
| 7.7.9 | S | Group names; call waiter; feedback before public review | done | group names; call waiter; our own question first, then the venue's public review page (Guest ordering settings); api:ordering/review-link.test.ts, guest.test.ts | Shown to everybody unless the venue chooses otherwise: review sites forbid asking only pleased guests |
| 7.7.10 | S | Code survives table rename or move | done | the code lives on the table row; floor.test.ts "keeps a table's code when it is renamed and moved" | "New code" on purpose replaces it |
| 7.7.11 | S | Recognition by phone code with allergies and favourites | done | guest:known.tsx, usual.tsx; guest/past.ts; domain/usual.test.ts; guest.test.ts ("a known guest and their usual"); e2e/guest-rest.spec.ts | |
| 7.7.12 | S | Takeaway and pick-up QR | done | shop QR on web:pages/console/guest-ordering; guest.test.ts; e2e/guest-ordering.spec.ts | No print layout for that QR |
| 7.7.13 | D | QR works on venue Wi-Fi without internet | done | table cards carry a second code for the venue computer's address on its Wi-Fi (Guest ordering settings); the venue server takes guest orders itself (ordering/two-servers.test.ts); e2e/floor.spec.ts "a second code" | The venue types its computer's address, which has to stay the same. Not tried on a real venue network |

## 7.8 Own online ordering, kiosk and phone

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.8.1 | M | Branded web ordering on own domain: pick-up, delivery, scheduled | partly | `/order/:branch`; guest/shop.ts, send.ts; application/web-address.ts; apps/api/test/own-web-address.test.ts; deploy/Caddyfile; links carry the proved address (own-web-address.test) | Waits for a real domain and certificate to try it on |
| 7.8.2 | M | Delivery zones by map, minimum, fees, lead time | partly | core `geo.ts` and test/geo.test.ts; guest.test.ts ("inside a circle or a drawn area"); web:pages/console/guest-ordering/area-shape.tsx; e2e/delivery-areas.spec.ts; extra minutes by area (guest.test "further away") | Waits for a map company account: areas are drawn on a plain grid and no address is looked up |
| 7.8.3 | S | WhatsApp ordering; Instagram and Google links | partly | inbox/application/order-chat.ts; apps/api/test/order-by-whatsapp.test.ts; shop URL can be pasted anywhere | Waits for Meta to approve a WhatsApp account; Google and Instagram links are pasted in the venue’s own accounts |
| 7.8.4 | S | Call-centre screen: caller ID, address history, branch routing | partly | web:features/ordering/phone-panel.tsx; application/phone.ts; ordering/phone.test.ts; e2e/phone-orders.spec.ts; e2e/inbox.spec.ts; other branches’ areas shown to the agent (phone.test) | Waits for a real phone system. An order is not moved between branches: the agent switches branch |
| 7.8.5 | S | Self-order kiosk with accessible height and language | partly | `/kiosk` (guest/scan.ts); guest.test.ts; e2e/guest-ordering.spec.ts, guest-rest.spec.ts (Arabic); lower-screen button (e2e/guest-ordering) | The kiosk charges the card machine assigned to it (kiosk-pay.test; e2e/kiosk-card, EN and AR) or shows the bill's code. Only the test machine: no real one tried (7.23.4) |
| 7.8.6 | S | Pause or slow orders per channel | done | `pauseShop`, `slowShop`; guest.test.ts ("slows down when the kitchen is busy"); web:features/ordering/guest-desk.tsx; pause for table codes and kiosk (guest.test; e2e/guest-ordering "pauses table orders") | Delivery apps are paused on their own screen |
| 7.8.7 | S | Branded app | partly | api:ordering/application/guest/app.ts, guests/application/app-offers.ts; apps/api/test/guest-app.test.ts; e2e/guest-app.spec.ts; points and stamps for a proven guest (guest.test) | Waits for a real phone and push service to try it; app stores need developer accounts and a wrapper |
| 7.8.8 | D | Bag inserts and next-order offers | done | Reports, Next-order offers (off until switched on, channel by channel; delivery apps off with the reason said): one slip with a code for each order that leaves, printed or from the browser; the code takes a share off the dishes in the own online shop, once for the code and once for the number; slips and returns counted; ordering/offers.test.ts; e2e/offers.spec.ts | Never tried on a real printer. One switch for all delivery apps, not one per app. The shop button shows the price before the code |

## 7.9 Delivery aggregators

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.9.1 | M | All apps' orders into one queue, KDS and stock | partly | pos/apps (channels/orders.ts); orders.test.ts:54,77; test/app-to-books.test.ts:166; e2e/channels.spec.ts:36; Deliverect: channels/delivery-companies.test.ts, app-checks.test.ts "connecting an app through a middleman" | Deliverect is built and never tried with a real account. The apps themselves give their interfaces to partners only, or publish none |
| 7.9.2 | M | Menu, price, photo, availability push; open, close, busy | partly | delivery-apps menu and setup tabs (sendMenu, setStore); two-servers.test.ts:72,83; channels/delivery-companies.test.ts | Through Deliverect: sold out, open, closed and busy; never tried for real. No menu, price or photo is pushed. By-hand apps get an Excel export |
| 7.9.3 | M | Auto-accept with limits, loud alert, escalation | partly | auto-accept holds a wrong price; unanswered orders are raised, then raised again with a message; api:channels/app-checks.test.ts, orders.test.ts; e2e/channels.spec.ts | Waits for delivery-app accounts (only the practice app calls) and, for the message, a WhatsApp account. A browser plays the chime only after the screen was tapped |
| 7.9.4 | M | Per-platform mark-up and item mapping report | done | delivery-apps menu tab: own price per item, mark-up, unmatched names, and the matched names with their dishes, with Excel; api:channels/app-checks.test.ts | - |
| 7.9.5 | S | Payout reconciliation | done | delivery-apps/payouts-tab.tsx; domain/statement.test.ts; test/app-to-books.test.ts:80,105; e2e/channels.spec.ts:92 | File import only; never tried on a real statement |
| 7.9.6 | S | Missing-item and dispute log with photo evidence | done | payouts differences; "Complaints" tab with picture, amount and state; api:channels/app-checks.test.ts; e2e/channels "a complaint about an app order" | Sending it to the app is done by a person on the app's site |
| 7.9.7 | S | Profit per platform after commission, packaging, ads | done | Commission, packaging, food and advertising per app (channels/ads.test.ts, web:delivery-apps profit tab, e2e/channels.spec.ts) | Advertising is typed in: no file or app feed brings it |
| 7.9.8 | S | Manual entry fallback | done | features/channels/type-order.tsx; orders.test.ts:210,219; e2e/channels.spec.ts:36 | |
| 7.9.9 | D | Commission audit against contract rate | done | statement against app terms (commission_differs); statement.test.ts; e2e/channels.spec.ts:92 | One flat rate and per-order fee per app |

## 7.10 Own delivery and drivers

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.10.1 | S | Driver app, assignment, batching, status, proof of delivery | done | pos/my-deliveries, console/drivers; leave with several; name or picture as proof; drivers.test "gives change out of a drawer..."; e2e/channels.spec.ts "a driver works from their own phone..." | A web page on the phone, not an app from a store; no live position |
| 7.10.2 | S | Cash float and settlement per driver | done | change given from a drawer and counted back with the cash; drivers.test.ts "gives an order to a driver..." and "gives change out of a drawer..."; e2e/channels.spec.ts | - |
| 7.10.3 | S | Tracking link; zones; pay per trip or hour | done | guest/track; shop zones and fees; pay per trip and hour (drivers.test "gives change out of a drawer...") | Pay is a report for payroll, not booked. Live map position needs the phone to share it |
| 7.10.4 | S | Third-party courier dispatch | partly | console/drivers "Courier companies"; api:channels/couriers.test.ts, courier-companies.test.ts; e2e/channels "a courier company is added, priced and booked" | Quiqup and Carriyo built, never tried with a real account; the price is the one typed from the contract. Jeebly, Lyve, Careem and noon offer no public interface |
| 7.10.5 | S | Vehicle, licence, permit expiry | done | licence, registration, permit, insurance, visa, health card; drivers.test "keeps a driver with a lapsed permit at home", "warns about papers..." | The vehicle is its plate; vehicles shared between drivers are not listed |

## 7.11 Reservations, waitlist and events

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.11.1 | M | Diary linked to floor plan; phone, walk-in, web widget | done | web:pages/pos/host (timeline, `FloorPlan`); pages/guest/book; reservations.test.ts:45,305; e2e/reservations.spec.ts:23,67,99; embeddable booking page (test/booking-widget.test.ts; e2e "into its own website") | Tried in one browser, on no real website |
| 7.11.2 | M | Confirmations and reminders by WhatsApp and SMS | done | api:inbox/application/listeners.ts:104-124; inbox.test.ts:112,142; reservations.test.ts:235; two-servers.test.ts:95 | Meta and SMS providers never tried for real |
| 7.11.3 | M | Waitlist with quoted time | done | pos/host; reservations.test.ts:168; availability.test.ts:110; e2e:23 | |
| 7.11.4 | S | Deposits, card hold, no-show and late-cancel fees | partly | reservations/deposits.test "is paid by the guest on their own page", "goes onto the bill", "is kept from the deposit of a party that did not come", "cannot be dodged"; test/booking-to-books.test; e2e/reservations | No card hold, on purpose (decided 2027-01-02): a card authorisation lapses after about 7 days, so it could only cover near bookings, and no hold could be proved without a real payment company account. A fee is kept from a deposit already paid |
| 7.11.5 | S | Table combinations, turn-time, pacing per 15 min | done | reservations/domain/availability.ts; availability.test.ts:66,75,83; reservations.test.ts:81 | |
| 7.11.6 | S | Reserve with Google and other channels | partly | api:reservations/application/channels.ts, channels.test.ts, two-servers.test.ts; e2e/reservations.spec.ts | Own signed interface and a practice channel only. Google takes only approved partners: declared, nothing built. No real service connected; partners are not told of changes staff make |
| 7.11.7 | S | Private events: enquiry to final invoice | done | private-events (every venue, with a room or area held) and catering; private-events.test; catering.test; quote-send.test; e2e/segments.spec.ts "a restaurant lets its private room..." | The table diary does not block the held area |
| 7.11.8 | S | Occasion notes passed to service team | done | booking form; pos/host; the order's note carries occasion, notes and allergies to the waiter, kitchen screen and paper; api:test/booking-to-kitchen.test.ts | - |
| 7.11.9 | D | Booking value forecast for prep and rota | done | Bookings are valued at the usual spend per guest in the forecast, catering events at their agreed price, and feed the prep list and missing shifts (api:insights/application/forecast.ts, prep.ts) | Catering guests do not raise the rota: events have no time of day |

## 7.12 Guests, regulars, loyalty and marketing

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.12.1 | M | Profile by phone: history, notes, allergies, likes, dislikes | done | web:pages/console/guest-profile; guests.test.ts:17; flows.test.ts:99,162; e2e/guests.spec.ts:4 | "Likes" are only order history, tags and a note |
| 7.12.2 | M | Attach to seat or tab in two taps, by phone, regular number, QR | done | "Guest" on the order screen, then a tap; Enter takes the first found; a guest's printed card read by a barcode reader; e2e/guests.spec.ts "two taps, and by their own card" | On the order or tab, not on one seat. QR needs a reader: no camera scanning |
| 7.12.3 | M | Allergy and preference to waiter screen and kitchen ticket | done | ordering orders.ts:191, lines.ts:99; ticket-card.tsx:86; ordering.test.ts:289,323,852; e2e/ordering.spec.ts:71-95 | A guest attached after items were added does not get "avoid" removals applied to them (allergy check still runs on send) |
| 7.12.4 | M | Consent, opt-out, export, deletion | done | guest-profile/privacy.tsx; pages/guest/unsubscribe; privacy.test.ts:118,248; inbox.test.ts:720 | |
| 7.12.5 | S | Monthly spend, rhythm, favourites, last visit | done | guest-profile/overview.tsx; domain/habits.test.ts:59,92; flows.test.ts:162 | |
| 7.12.6 | S | Lapse alert with suggested action | done | pages/console/guests-slipping; flows.test.ts:266; rhythm.test.ts:32,68 | |
| 7.12.7 | S | Points, stamps, tiers, cashback, birthday; earn and burn offline | done | guests-loyalty; pos/pay rewards; flows.test.ts "habits and loyalty"; guests/cashback.test.ts; value.test "a reward while a terminal is taking the bill"; two-servers.test.ts | Points and cashback are spent offline; what a venue earns shows after it syncs |
| 7.12.8 | S | Gift cards and store credit: sold, redeemed, expired, liability | done | pos/gift-cards; guest/gift-card; payments/gift-cards.test "stays what the books owe through giving, spending, refunding and expiry"; gift-online.test; sale-receipt.test; e2e/payments | Payment companies, text messages and printers never tried for real. A card cannot be topped up online |
| 7.12.9 | S | Segments and campaigns, WhatsApp, SMS, email, attribution | done | guests-marketing; privacy.test "count what the people messaged spent"; inbox.test (SMS, WhatsApp); guests/email-campaign.test.ts | Never tried with a real WhatsApp, SMS or email service |
| 7.12.10 | S | Merge duplicates; profiles shared across branches | done | features/guests/merge-dialog.tsx; privacy.test.ts:70; two-servers.test.ts:125,177 | |
| 7.12.11 | S | Do-not-serve list with reason and access control | done | guest-profile/dialogs.tsx; permission `guests.block`; Guests > Do not serve; reservations/blocked.test; guests/recovery.test "lists the blocked guests" | |
| 7.12.12 | S | Review and complaint inbox with recovery offers | partly | guests-feedback: answer with credit for next time; guests/recovery.test; privacy.test.ts; e2e/guests.spec.ts | Reviews on outside sites are not read (needs those accounts) |
| 7.12.13 | S | Prepaid passes and subscriptions | partly | Passes: pos/gift-cards, pos/pay "Prepaid pass". Coffee and meal plans: pos/subscriptions, the guest’s own link to pause and end; payments/subscriptions.test; e2e/subscriptions.spec.ts | A due month is asked for by itself: the guest gets their own page to pay it, two reminders, and the plan waits after the venue's grace days; who has not paid is listed (payments/plan-renewal.test; e2e/subscriptions, EN and AR). Charging a saved card by itself is not built: it needs a real payment company account to prove |
| 7.12.14 | D | "Make it my usual" one-tap order | done | guest order usual.tsx "Add this to my order"; guest.test.ts:713; e2e/guest-rest.spec.ts:246 | On the guest's own phone only, not on the staff screen |

## 7.13 Bars, lounges and nightclubs

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.13.1 | M | Tab by name, card or table; move bar to table | done | web:pages/pos/bar; api:nightlife/application/tabs.ts; nightlife.test "opens by name or card, moves to a table..."; e2e/nightlife.spec.ts | Move is to a table only, not table back to bar |
| 7.13.2 | M | Card pre-authorisation, top-up, walk-out | partly | api:nightlife/application/tabs.ts, infrastructure/card-hold.ts; nightlife.test "invoices a walk-out in full with its VAT..."; nightlife.test "keeps every approval code of a card held twice..." | No driver pre-authorises yet, and none was tried with an outside account: staff pre-authorise on their own terminal and type each code; all codes are kept with their amounts |
| 7.13.3 | M | Happy hour, ladies' night, event pricing | done | /menu/prices; api:catalog/domain/pricing.ts; packages/core/test/schedule.test.ts:11-28; api:catalog/catalog.test.ts:244; e2e/catalog.spec.ts:160 | By day, time, date, branch, channel. Nothing depends on who the guest is |
| 7.13.4 | M | Spirits by measure/bottle/glass/jug; cocktails as recipes | done | Sizes with recipe scale (`scaleBp`) and option recipes; api:stock/stock.test.ts:148 | Generic sizes; no bar preset |
| 7.13.5 | M | Fast bar mode: two-tap, repeat round, low light | done | web:pages/pos/bar (one tap on a drink, "Same again", dark theme); e2e/nightlife.spec.ts | Drinks that need a choice are ordered on the order screen |
| 7.13.6 | S | Minimum spend with live meter and shortfall | done | web:pages/pos/vip, features/nightlife/order-meter.tsx; nightlife.test "shows what is left of the minimum and charges the shortfall"; e2e/nightlife.spec.ts | Measured against the bill total |
| 7.13.7 | S | Bottle service, leftover bottle storage | done | web:features/nightlife/packages.tsx; nightlife.test "sells a package in one go with its mixers..." (stock per bottle, minimum spend); leftovers in pos/cloakroom; the floor is told to bring each bottle out; e2e/nightlife.spec.ts | A package is a set menu the owner marks. The presentation itself (sparklers) is what staff do when told |
| 7.13.8 | S | Cover charge, tickets, credit, wristbands, re-entry | done | api:nightlife/application/door.ts; nightlife.test "charges the cover on a bill...", "sells entry tickets..."; web:pages/pos/door | Sold at the door and on the venue's own page (nightlife/tickets.test.ts; e2e/tickets.spec.ts). A guest let in on a cover or ticket without a wristband number gets no drink credit (door.ts) |
| 7.13.9 | S | Guest list, door check-in, headcount | done | web:pages/pos/door; nightlife.test "counts people, keeps to capacity...", "follows the guest list...", "refuses an admission without an ID..."; e2e/nightlife.spec.ts | |
| 7.13.10 | S | Promoter and host commission | done | web:pages/console/nights (promoters), night-detail Profit tab; nightlife.test "follows the guest list..." | Commission is worked out, not paid or booked |
| 7.13.11 | S | VIP table map, price by night | done | web:features/nightlife/vip-plan.tsx, pos/vip; night-detail VIP tables tab; e2e/nightlife.spec.ts | Table arrangement is the floor plan; it cannot differ for one night |
| 7.13.12 | S | Drink tokens and comps with per-manager limits | done | api:nightlife/application/comps.ts; nightlife.test "stops a manager at their nightly limit and takes a token once" | One limit setting for all managers; tokens are read out, not printed; a token takes any drink, a whole bottle too |
| 7.13.13 | S | Age-check prompt and refusal log | done | web:features/ordering/id-question.tsx (order screen, accepting a guest’s order), pos/bar, pos/door (minimum age, ID seen, refusals); ordering/id-check.test.ts; e2e/ordering.spec.ts; nightlife.test "records a refusal..." | Refusal of entry without an ID is a setting |
| 7.13.14 | S | Pour variance | done | /stock/usage; api:stock/application/reports.ts; stock.test.ts:306-345 | Per ingredient; not per bottle, shift or bartender |
| 7.13.15 | S | Shisha: flavours, coals, session time, deposit | done | web:pages/pos/shisha; nightlife.test "keeps to the seats of the permit...", "holds a deposit for the pipe..."; e2e/nightlife.spec.ts | Flavours are a list in Night settings |
| 7.13.16 | S | Cloakroom and lost property | done | web:pages/pos/cloakroom; nightlife.test "numbers tickets from one each night..."; e2e/nightlife.spec.ts | No printed ticket |
| 7.13.17 | D | DJ and event profit | done | api:nightlife/application/report.ts; night-detail Profit tab; e2e/nightlife.spec.ts | Cost of drinks and staff is not taken off |
| 7.13.18 | D | Live floor view of spend against minimum | done | web:pages/pos/vip (room plan and list with live remaining); e2e/nightlife.spec.ts | |

## 7.14 Inventory

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.14.1 | M | Purchase, stock and recipe units with conversions | done | Packs: web:features/stock/ingredient-form.tsx, units.tsx; api:purchasing/domain/amounts.test.ts:5; stock/domain/domain.test.ts:142 | One pack level (no case-of-boxes chain) |
| 7.14.2 | M | Auto depletion incl. modifiers and packaging | done | api:stock/application/sales.ts; stock.test.ts:148; domain.test.ts:79 | - |
| 7.14.3 | M | Low-stock alerts (push/email/WhatsApp) and suggested order | done | api:stock/application/movements.ts `announceLow`; stock.test "says at once that meat fell under 5 kg"; 09:00 list; push, email and WhatsApp by each person's choice (platform/notices, stock/notice-kinds.test); /purchasing/tonight | Never tried on a real phone or mail service |
| 7.14.4 | M | Several stores per branch | done | `stock.place`; move between store rooms on /stock; stock.test "moves stock between the store rooms" | - |
| 7.14.5 | M | Full and partial counts on phone, blind | done | /stock/count; stock.test "counts blind", "walks a shelf in the order set, knows printed codes"; e2e/stock "a count on a phone keeps going without a connection", EN and AR | Opening the app with no connection is not covered; camera scan never tried on a real phone; daily count kind has no test. |
| 7.14.6 | M | Waste log with reason, photo, value | done | /stock/log with "See the photo"; stock.test.ts; e2e/stock "the photo taken of wasted food can be seen again" | - |
| 7.14.7 | M | Actual against theoretical variance | done | /stock/usage; stock.test.ts:306-345 | - |
| 7.14.8 | S | Batch, expiry, FEFO, labels | done | domain.test.ts:205; purchasing.test.ts:103; /print/label; e2e/compliance.spec.ts:183 | Label is typed by hand, not printed from a batch or production |
| 7.14.9 | S | Scale link and scale barcodes | partly | devices `domain/barcode.ts` (weight, and price for the prefixes a venue names); devices.test "reads the weight"; e2e/devices.spec (label read back, price label) | Only the test scale; no real scale or its labels tried |
| 7.14.10 | S | Open bottles by weight or tenths | done | Full and empty bottle weights on the ingredient; "weigh" on the count sheet; packages/core/test/bottle.test.ts; e2e/stock "an open bottle is weighed" | Never tried with a real scale connected; the weight is typed |
| 7.14.11 | S | Negative-stock policy and back-dated recalculation | done | `belowZero` in the costing rules; `stock.recost`; stock.test "what may go below zero", "a bill entered late" | Prepared items made before a late bill keep their cost |
| 7.14.12 | S | Transfers between stores and branches | done | /stock/transfers; between store rooms on /stock; refusal with reason and pictures; stock.test, stock/two-servers.test, e2e/stock | A move inside a branch has no dispatch and receipt step. |
| 7.14.13 | S | Returnables | done | /purchasing/returnables; api:purchasing/application/returnables.ts; returnables.test "books the deposit...", "turns what goes back into a claim...", "writes off...", "reminds once..."; e2e/returnables.spec.ts | The deposit is a bill line "Container deposits". Containers are not scanned and have no serial numbers |
| 7.14.14 | S | Non-food stock and breakage | done | Categories smallware, uniform, packaging, cleaning; waste reason "broken"; stock.test "keeps plates and uniforms, and takes out what breaks" | |
| 7.14.15 | D | Forecast by weekday, season, booking, event | done | Per dish and part of the day by weekday, Ramadan, Eid and holidays, season, bookings and catering events, saying what it rests on and how far off it was (api:insights/domain/demand.ts, web:reports/dishes) | Entertainment events do not raise it; the season needs a year of sales |

## 7.15 Recipes, costing and menu engineering

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.15.1 | M | Recipes by weight, cost and margin | done | /stock/recipes; e2e/stock.spec.ts:7; stock.test.ts:252 | - |
| 7.15.2 | M | Sub-recipes | done | Prep items; domain.test.ts:98,122; stock.test.ts:347 | - |
| 7.15.3 | M | Yield and trim loss | done | `usableBp`, ingredient form; domain.test.ts:98; planned/actual batch stock.test.ts:347 | By-products of one fish not split |
| 7.15.4 | M | Cost method choice | done | /stock/recipes costing dialog; stock.test.ts:252; stock/two-servers.test.ts:117 | - |
| 7.15.5 | M | Recipe versions with effective dates | done | `effective_from`, scheduled and withdrawn changes, old versions in the recipe editor; stock.test "keeps selling by the old one until then"; e2e/stock | - |
| 7.15.6 | S | Packaging, garnish, staff-meal cost | done | takeaway-only lines (stock domain.test.ts); staff meal on /stock/log leaves stock at its cost (stock.test "takes a staff meal out of stock") | - |
| 7.15.7 | S | Cost by channel incl. each app after commission | done | /delivery-apps profit tab (per app), app-to-books.test "shows what the app leaves..."; /reports profit_channels; till-to-reports.test | No per-dish view by channel; channel report uses one commission rate |
| 7.15.8 | S | Menu engineering matrix | done | /stock/menu-engineering; stock.test.ts:167; domain.test.ts:235 | - |
| 7.15.9 | S | Price-rise alert with dishes and suggested price | done | api:stock/application/recipes.ts and price-check.ts; warning while a bill is typed (e2e/purchasing "a dearer bill is warned about"); stock.test "is warned about before and after saving" | Suggested price is on the page, not in the alert. |
| 7.15.10 | S | Substitute ingredients | done | /stock/substitutes; test/substitutes.test.ts (shelf to kitchen ticket); domain/substitutes.test; e2e/stock "a substitute is agreed" | Printed menus are not changed. On claude/supply-rest. |
| 7.15.11 | S | Allergen roll-up to dish | done | stock.test.ts:420; web:pages/console/menu-item/page.tsx:400-422 ("mark them"); /stock/recipes warning | Staff must press to copy it onto the menu item |
| 7.15.12 | S | Recipe book with photos and method, locked | done | Kitchen screens, Recipe book: amounts for one portion, steps and photos, no costs, for whoever holds "read the recipe book" (kitchen); an approved recipe and its photos are locked until unlocked; stock/recipe-book.test.ts; e2e/recipe-book.spec.ts | Approval is per dish; option and prepared-item recipes are not in the book or locked |
| 7.15.13 | D | What-if simulator | done | Supplier price, portion and menu price changes against four weeks of sales: margin per dish and profit, nothing saved (api:insights/application/what-if.ts, stock/application/what-if.ts, web:reports/what_if) | One change of each kind at a time; assumes the same number is sold; option recipes do not scale with the portion |

## 7.16 Purchasing and suppliers

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.16.1 | M | Supplier record | done | /purchasing/suppliers; purchasing.test; e2e/purchasing | One contact. Minimum order is topped up on tonight's order, elsewhere only warned. |
| 7.16.2 | M | Price list with full history | done | Price list tab; e2e/purchasing.spec.ts:12; bill price history stock.test.ts:268 | - |
| 7.16.3 | M | Request, approval, order, receipt, bill: three-way match | done | /purchasing/requests (kitchen asks, buyer orders or declines); purchasing.test "lets the kitchen ask", "needs a manager above that percentage"; bill shows the difference from order and delivery | Only lines tied to a delivery of an order are compared with its price. |
| 7.16.4 | M | Short, damaged, substituted; credits and returns | done | Refused packs, partly received, close a short order, credit with returned qty; purchasing.test "lets a short order be closed", "links what came instead to the line that was ordered" | - |
| 7.16.5 | M | Payables ageing and due reminders | done | /money/pay-suppliers age groups; daily reminder `ledger.bills_due`; core/ageing.test, ledger.test "reminds of bills due soon or late" | - |
| 7.16.6 | S | Send orders by WhatsApp/email/PDF; standing orders | done | Send by email or WhatsApp, supplier confirms by link; purchasing/sending.test, e2e/purchasing; /print/purchase-order; standing orders: purchasing.test "makes the same order again", e2e/purchasing | Real email service and WhatsApp template never tried. |
| 7.16.7 | S | Receiving checks: temperature, expiry, photo | done | purchasing.test (temperature, "asks why goods past their date were taken"); e2e/purchasing "a delivery photo can be seen again" | - |
| 7.16.8 | S | Bill capture by photo with line matching | done | /purchasing/bills/read; PDF text read on our own server, otherwise the company's language model; purchasing/reading.test, reading-model.test, pdf-text.test; e2e/purchasing "photographs a bill" | A photo or scan is typed beside the picture unless a model is switched on; no call has reached a real provider. |
| 7.16.9 | S | Compare quotes; preferred and backup supplier | done | /purchasing/prices with "Buy from"; purchasing.test "preferred supplier"; e2e/purchasing | |
| 7.16.10 | S | Rebates, free goods, consignment | done | Free packs, /purchasing/consignment, /purchasing/rebates; rebates booked (rebate-to-books.test); used, unbilled consignment accrued nightly in account 2015 (consignment-to-books.test); e2e/purchasing | The accrual is at the agreed price without VAT |
| 7.16.11 | S | Post-dated cheque register | done | /money/pay-suppliers cheques tab; api:ledger/application/payables.ts; ledger/ledger.test.ts:279 | Cloud only |
| 7.16.12 | D | Supplier e-invoice intake into stock and payables | partly | /einvoicing "From suppliers", Make a bill, into the same draft bill as a photo; purchasing/einvoice-bill.test "starts a bill with its supplier and lines, and is billed once", "joins an e-invoice to the bill typed from paper..." | Test provider only; no test takes an e-invoice into stock; a person says which line is which ingredient the first time |
| 7.16.13 | D | Supplier portal and price benchmark | partly | /supplier/:token (link per supplier, can be withdrawn), /purchasing/from-suppliers; purchasing/portal.test.ts; e2e/purchasing "a supplier answers from their own page" | No price benchmark between customers, on purpose: it would share their data. Cloud only. On claude/supply-rest. |

## 7.17 Multi-branch, multi-brand, central kitchen and franchise

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.17.1 | M | One login, consolidated reports | done | /reports over all branches; head-office stock, losses and low items of every branch; many-branches.test "puts the stock of both branches side by side"; e2e/segments.spec.ts "head office..." | - |
| 7.17.2 | M | Central menu with local overrides | done | Menu branches, price rules per branch, item "not in branches"; catalog.test.ts:177,244 | - |
| 7.17.3 | S | Several brands from one kitchen, separate menus and reports | done | Brands, menus, items per brand; brand on table cards, kitchen tickets (screen and paper), packing bags; profit by brand; brands-one-kitchen.test | - |
| 7.17.4 | S | Central kitchen: plan, batch, order, dispatch, transfer price | done | /stock/transfers; /kitchen-orders, transfer prices, production plan; groups.test "takes orders from a branch..." and "leave the kitchen when sent and arrive at the branch when received, once"; e2e/segments.spec.ts | Production plan is the day's totals, without batches or times |
| 7.17.5 | S | Multiple legal entities and TRNs | done | Settings, Company; api:tax/entities.test; apps/api/test/group-month.test.ts (each company's books balance, VAT, payment, month end); entities-two-servers.test; e2e/entities.spec.ts | The debt between two of the companies is not booked; loans and entries without a branch are the first company's; purchase orders are not split; the law on transfers was read in secondary sources only |
| 7.17.6 | S | Franchise: royalty, fee, locked menu, score | done | royalty and marketing fee per branch; franchise visits with a score; menu closed to franchisee staff by company-wide permissions; groups.test; many-branches.test "scores a franchise visit" | Fees are worked out, not invoiced between legal entities (7.17.5) |
| 7.17.7 | S | Branch groups, area managers, scheduled roll-outs | done | head-office: branch groups, area manager of a group, price changes from a date (many-branches.test; e2e/segments.spec.ts) | Roll-outs change prices only, not new dishes or menus |
| 7.17.8 | S | Food court, hotel outlets, shared stock | done | a branch of kind "store" whose transfers to outlets are received by themselves (store-room.test; store-room-two-servers.test); hotel outlet room charges and package inclusions; a food court as one branch with several brands (brands-one-kitchen.test) | An outlet cannot pull by itself: it asks, and the store sends |
| 7.17.9 | D | Branch benchmarking with causes | done | Branches beside the best seller over 28 days, the gap split into fewer and smaller bills, with ingredients, discounts and cancellations in money a day (api:insights/domain/branches.ts, web:reports/why_branches) | Staff cost, waste and rent are not among the causes |

## 7.18 Accounting, cash flow and tax

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.18.1 | M | Automatic daily journal from sales, tenders, tax, tips, discounts, cost of sales | done | api:ledger/application/handlers.ts; api:ledger/domain/posting.test.ts; apps/api/test/till-to-books.test.ts; web:pages/console/accounts | Discounts are netted into sales, no own account |
| 7.18.2 | M | VAT per line, VAT report, audit-ready export | done | tax/tax.test.ts (report, audit file), tax/reverse-charge.test.ts, tax/audit-file.test.ts; e2e/tax.spec.ts; /money/vat | Audit file layout and VAT boxes not checked against an official FTA page. Box 2 and the questions after box 14 are left to a tax agent, said on the screen |
| 7.18.3 | M | Expenses, payables, receivables, bank and cash accounts | done | ledger/house-accounts.test.ts, apps/api/test/account-to-books.test.ts, payments/company-and-account.test.ts; e2e/ledger.spec.ts; /money/customer-accounts, /pos/accounts | No receipt or undo for account money taken at the till |
| 7.18.4 | M | Card, cash, aggregator settlement matching to bank | done | /money/payouts, /money/bank, /delivery-apps payouts; app-to-books.test "enters the payout..."; ledger.test.ts:308; e2e/channels, e2e/ledger | No real gateway or app statement tried |
| 7.18.5 | M | P&L by branch, balance sheet, cash-flow statement | done | ledger/reports.test.ts (balance sheet, cash flow); /money/accounts, /money/month-end | - |
| 7.18.6 | M | Export to Xero, QuickBooks, Zoho, Tally, Odoo | partly | ledger/reports.test.ts; ledger/domain/export.test.ts (a sample file for each format) | The programs’ own pages could not be reached, so the formats are not checked against them, and none was tried in the program |
| 7.18.7 | S | E-invoicing through accredited provider, B2B sales and purchases | partly | tax/einvoice.test.ts (PINT AE; XML passed the schematron by hand), purchasing/einvoice-bill.test.ts | Test provider only; official examples and data dictionary not reachable; gaps listed in docs/modules/tax.md |
| 7.18.8 | S | Cash-flow forecast: rent cheques, payroll, suppliers, VAT, loans | done | ledger.test.ts, ledger/assets-loans.test.ts; e2e/ledger.spec.ts; /money/cash-flow | - |
| 7.18.9 | S | Configurable levy stack with correct VAT order | done | packages/core/test/tax.test.ts:67; tax.test.ts:66; /settings/charges | One fee field per branch (no several levies at once) |
| 7.18.10 | S | Budget vs actual; prime cost daily or weekly | done | Budget against actual by month and branch, and prime cost by day (ledger.test "budget against actual", till-to-reports.test "gives prime cost by day"; /money/budget, /reports/prime) | Weekly prime cost is the total of a week chosen in the report |
| 7.18.11 | S | Fixed assets, depreciation, prepaid rent and fees | done | ledger/assets-loans.test.ts, bill-assets.test.ts, apps/api/test/equipment-to-books.test.ts; e2e/ledger.spec.ts | - |
| 7.18.12 | S | Corporate-tax working papers; period lock | done | ledger.test.ts (lock), ledger/reports.test.ts (9% and relief), month-end.test.ts; /money/month-end | - |
| 7.18.13 | S | Accountant login at no extra charge | done | built-in `accountant` role; tax.test.ts:207-252; plans are priced by branch, not by user | - |
| 7.18.14 | D | Daily true profit per branch, channel, dish | done | Each dish has its full net profit: wages, rent and other costs of the books shared by sales, adding up to the books (api:insights/application/reports.ts, domain/net-profit.ts; till-to-reports.test) | The share is by sales, not by time or space; not for one food group or hour |

## 7.19 Staff, rota and payroll

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.19.1 | M | Staff records, roles, PINs, documents | done | api:people/people.test.ts:60, 103; e2e/people.spec.ts:47, 80; /team/staff, /settings/people | - |
| 7.19.2 | M | Clock in/out, breaks, late and absence | done | people.test.ts (clocking; "late, absent and commission"); domain/pay.test.ts; e2e/people.spec.ts (break and clock-out, venue without internet); /clock, /team/attendance | - |
| 7.19.3 | S | Rota with labour-cost target, swaps, leave | done | people.test.ts:235, 378; e2e:80, 135; /team/rota | Target line itself untested |
| 7.19.4 | S | Payroll with WPS file, allowances, deductions, advances, overtime, end of service | done | people.test.ts:406, 519; domain/pay.test.ts; e2e:157; /team/payroll | WPS layout not tried with a bank |
| 7.19.5 | S | Expiry reminders: visa, labour card, EID, health card, training | done | people.test.ts:214; application/reminders.ts; DOCUMENT_KINDS | - |
| 7.19.6 | S | Service charge and tips into payroll | done | people.test.ts ("follows hours until the month is locked"); domain/share.ts | Late hours of a locked month count in the next month's sharing |
| 7.19.7 | S | Staff app: rota, payslip, leave, announcements, several languages | done | /my (installs from the phone's home screen), /clock, payslip; e2e/people.spec.ts (Hindi and Urdu, clocking by phone); shared/i18n/staff.test.ts | Hindi, Urdu, Bengali, Filipino, Malayalam, Nepali and Tamil texts are machine-made and need a person to check. Holiday names are English and Arabic only |
| 7.19.8 | S | Staff meal, breakage, uniform deductions within limits | done | domain/pay.test.ts:188; ledger.test.ts:488; web:pages/console/team/payroll/extras.tsx | Limits marked "not in docs/research" (labour.ts) |
| 7.19.9 | S | Sales and upsell performance, commission | done | people.test.ts (commission, sales per person); /team/performance (sales per hour, average bill) | - |
| 7.19.10 | S | Training records and digital checklists | done | apps/api/test/staff-to-compliance.test.ts; e2e/people.spec.ts (training, checklists); /team/training, /team/tasks | - |
| 7.19.11 | D | Rota suggestion from forecast covers | done | people/suggest.test.ts, domain/suggest.test.ts; e2e/people.spec.ts; /team/rota | Follows guests for waiters and cooks only; other jobs follow typed staffing needs |

## 7.20 Compliance and food safety hooks

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.20.1 | M | Bilingual tax invoice and receipt, required fields, gapless numbers | done | web:features/tax/receipt.tsx and the printer both carry modifier names in both languages (apps/api/test/bilingual-papers.test.ts); tax/invoice.test.ts; e2e/tax.spec.ts | An option typed without an Arabic name prints in English |
| 7.20.2 | M | Retention and export of records for the legal period | done | append-only tables; closing keeps records (operator/leaving.test); legal hold; "Download everything" | Nothing is deleted when the period ends: removing books is left to the owner |
| 7.20.3 | S | Fridge, freezer, cooking, delivery temperature logs, manual or sensor | done | compliance.test.ts:183, 325; purchasing.test.ts:88; e2e/compliance.spec.ts:27; /safety | Manual only, no sensors |
| 7.20.4 | S | Opening, closing, cleaning checklists with photo and signature | done | e2e/compliance.spec.ts:52 (signature); people.test.ts:593 (photo); web:features/compliance/check-dialog.tsx | Two separate checklist systems: /safety signs, /team/tasks has no signature |
| 7.20.5 | S | Batch trace supplier to dish to customer, recall report | done | compliance/application/trace.ts by recipe; apps/api/test/recall-to-guests.test.ts | A dish with no recipe stays listed; only guests with a profile are known |
| 7.20.6 | S | Document vault with renewals | done | packages/uae-rules/src/licences.ts; compliance.test.ts:38, 83, 105; e2e:6; /compliance/licences | - |
| 7.20.7 | S | Inspection mode | done | application/inspection.ts; compliance.test.ts:509; e2e:77 | - |
| 7.20.8 | S | Incident log: illness, injury, allergen, complaint | done | compliance.test.ts:487; e2e:104; /compliance/incidents | - |
| 7.20.9 | S | Alcohol controls: areas, hours, age check, pork and alcohol separation | done | Floor: areas marked as licensed; /compliance/alcohol "only in the marked areas" (ordering/licensed-area.test); hours and dry days (compliance.test); ID question (ordering id-check); pork and alcohol store rooms (stock/apart.test); a menu mixing pork with other dishes cannot be published (catalog rules.test); e2e/kept-apart.spec.ts | A bill with no table is taken as served at the bar. Alcohol has a room of its own once one is marked |
| 7.20.10 | S | Calorie and allergen display | done | catalog/domain/rules.test.ts:42, 68; web:pages/guest/order/item-sheet.tsx; pages/print/menu; e2e/catalog.spec.ts:265 | Calories are typed, not from recipes |
| 7.20.11 | D | Food-safety submission to municipal platforms | missing | docs/modules/compliance.md "Open" | No official route (as the item expects) |

## 7.21 Reporting, alerts and AI

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.21.1 | M | Sales by hour, item, category, channel, staff, table, tender, tax | done | /reports (days, hours, weekdays, items, sections, channels, staff, tables, methods, tax); api:insights/application/reports.ts; apps/api/test/till-to-reports.test.ts; e2e/insights.spec.ts | Category means menu section |
| 7.21.2 | M | Best and worst sellers, food and drinks apart | done | /reports/items (food and drinks apart, by hour) and the owner's home; till-to-reports.test.ts `ranks food and drinks apart`; e2e/insights.spec.ts | - |
| 7.21.3 | M | Voids, comps, discounts, refunds report | done | /reports/voids, /reports/discounts (with comps), /reports/refunds; till-to-reports.test.ts; e2e/insights.spec.ts | - |
| 7.21.4 | M | Live owner app with daily summary by WhatsApp or email | done | owner home made for a phone; closing summary in the app, on the phone and by email with its figures; api:insights/application/summary.ts; insights/alerts.test.ts; platform/notices/notices.test.ts | WhatsApp carries the kind and a link, not the figures. The email and WhatsApp services were only tried with the practice senders |
| 7.21.5 | M | Every report exports to Excel and PDF; figures match | done | Every report exports to Excel and CSV and prints all its rows; payouts and e-invoicing print too (web:features/insights/printing.ts) | PDF is the browser’s print |
| 7.21.6 | S | Alerts: low stock, high void, cash short, late order, device offline, price rise, negative margin | done | /settings/alerts, /account (phone, email, WhatsApp, quiet hours); insights/alerts.test.ts, insights/two-servers.test.ts, platform/notices/notices.test.ts; e2e/insights.spec.ts | Web Push was never tried against a real push service or an iPhone |
| 7.21.7 | S | Compare with last week, year, Ramadan, holidays | done | compare with week, month, year, the Ramadan before and the same public holiday; insights/domain/domain.test.ts, till-to-reports.test.ts | 2026 holiday dates are estimates |
| 7.21.8 | S | Custom report builder; scheduled reports | done | A report built from one grouping, its columns and a channel, kept by name, beside the scheduled reports (api:insights/application/custom-reports.ts, web:reports/custom) | One grouping at a time; a saved report cannot be scheduled |
| 7.21.9 | S | Sales forecast | done | /reports/forecast, with how far off it was last week; insights/domain/domain.test.ts, insights/alerts.test.ts; e2e/insights.spec.ts | - |
| 7.21.10 | D | Ask in Arabic or English | done | Questions in English or Arabic about known topics, periods, branches and dishes, answered with a report and its figures, and said when not understood (api:insights/domain/question.ts, web:reports/ask) | No language service yet: it plugs in behind QuestionReader |
| 7.21.11 | D | Suggested actions with value, approved first | done | Price rises (at most 15%) and dishes to take off, each with its value over four weeks, applied only when approved; Not now hides it for 30 days (api:insights/application/suggestions.ts, web:reports/actions) | Only menu prices and dishes: no actions on stock, staff or suppliers |

## 7.22 Segment packs

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.22.1 | S | Cafe: sizes, milk swap, barista label, calibration waste, stamps, name on cup | done | pos/counter name on cup, cup labels, grinder waste; cafe-rush.test "keeps every cup, name, stamp and fil in sixty orders"; e2e/segments.spec.ts; sizes and milk from catalog, stamps from guests | Label printer never tried |
| 7.22.2 | S | Bakery: sale by weight, pre-orders with design notes, end-of-day markdown | done | console/bakery, pos/weigh, end of day prices; bakery.test; e2e/segments.spec.ts | Real scale never connected |
| 7.22.3 | S | Cloud kitchen: multi-brand, no tables, packing station, rider board | done | packing station, rider waiting, board by brand, brand on the kitchen ticket, no table pages (counter.test "does not let a bag leave..."; brands-one-kitchen.test; e2e/segments.spec.ts) | - |
| 7.22.4 | S | Catering: quotation, per head, pick list, hire, progress invoices | done | catering.test; catering-to-stock.test; quote-send.test; e2e/segments.spec.ts (caterer, client accepts) | Hire supplier has no field on the screen. Email and WhatsApp tried with test senders only |
| 7.22.5 | S | Hotel/beach: room posting, sunbed map, day passes, inclusions | partly | room charge, package inclusions, sunbed map, day passes, paid online booking (hotel.test; beach-online.test; e2e/segments.spec.ts) | Waits for a hotel's OPERA (OHIP) credentials: only the practice hotel system exists |
| 7.22.6 | S | Buffet and brunch | done | per head with children by age or height, beverage tier, time limit (counter.test "charges by age, keeps the time and warns once"; e2e/segments.spec.ts) | - |
| 7.22.7 | S | Food truck and events: mobile data, battery, cashless, one-day branch | partly | a branch for a day; cards only at a stall (counter.test); data measured: about 540 KB to open the till and 45 to 60 KB a sale, held under 2 MB and 300 KB by e2e/data-use.spec.ts | Battery use waits for a real phone to measure on |
| 7.22.8 | S | Canteen: prepaid balance, company billing | done | console/canteen prepaid and employer-paid plans, monthly bills, money given back, import and export (counter.test; e2e/segments.spec.ts) | - |

## 7.23 Hardware

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.23.1 | M | Android, iPad, Windows, browser; no own device | partly | Web app, web:public/manifest.webmanifest; e2e on desktop Chromium; e2e/handheld.spec on Android phone and tablet (Chromium), Safari, iPhone and iPad (WebKit); playwright.config.ts | Emulated devices, no real iPad or Android. In WebKit the offline reload cannot be tried by the tool. Several journeys are written for the desktop layout. CI runs desktop Chromium only |
| 7.23.2 | M | Receipt/kitchen printers network, USB, Bluetooth; Arabic tested | partly | apps/bridge/src/printer.ts; devices.test; test/from-till-to-paper.test; test/cash-to-drawer.test; apps/bridge/test/installer.test | Never on real hardware. No Bluetooth (only as serial or system printer). Windows bridge installer never run on Windows |
| 7.23.3 | M | Cash drawer, barcode scanner, customer display | partly | test/cash-to-drawer.test; e2e/devices.spec "cash at the counter prints the receipt and opens the drawer", "the guest sees the order on the customer screen" | Never on real hardware |
| 7.23.4 | M | Integrated card terminals | partly | bridge/test/terminals.test (every maker against a stand-in); devices/terminal-makers.test; devices.test "charges once however often the till asks" | Adyen, Stripe Terminal and Tap: never tried with a real account. Network, Magnati, NEOPAY, Geidea, Verifone, Ingenico and PAX give the interface only under contract. Refunds, tips and pre-authorisation are done on the machine |
| 7.23.5 | S | Label printer, scale, bump bar, kiosk, order-ready screen | partly | e2e/devices.spec (label); e2e/guest-ordering (kiosk); ordering.test (pickup numbers); number keys as bump bar (e2e/ordering) | Label printer and scale: never on real hardware |
| 7.23.6 | S | Card/wristband login; caller ID box; buzzers | partly | identity/cards.test; e2e/identity "a waiter gets a card"; devices/buzzers.test; e2e/devices "a guest takes a buzzer"; inbox.test "caller ID box" | Built, never tried with a real card reader, card, buzzer transmitter or caller ID box. The transmitter protocol (a number as a line of text) is an assumption |
| 7.23.7 | S | Device health page, remote assistance | done | web:pages/console/health; upkeep.test "remote help"; operator/support.test (support sees health with the grant); e2e/upkeep "saves a file for support and restarts a screen"; devices test print | Support may ask to restart a screen or print a test page, which the venue allows each time (operator/support.test, upkeep/two-servers.test, e2e/operator). No screen sharing or remote control of the computer |
| 7.23.8 | S | UPS and 4G failover guidance | done | web:pages/print/equipment (EN, AR, printable); docs/research/04-hardware-and-power.md; e2e/setup.spec.ts | Nobody has tried it in a venue |
| 7.23.9 | D | Published tested-hardware list with UAE suppliers and prices | partly | what to look for by interface and paper width, and what each device must do by venue type: web:pages/print/equipment; features/setup/equipment.test.ts | Not tried by us; no models, suppliers or prices |

## 7.24 Platform, offline, self-hosting and security

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.24.1 | M | Offline: orders, kitchen print, cash, table moves, receipts on LAN | done | ordering/two-servers.test; payments/two-servers.test; e2e/sync; devices two-servers.test (a venue prints without the cloud); e2e/devices.spec "a till keeps its open order through a reload"; https in the venue: deploy/box/certificates.test | Needs a server in the venue: a branch that runs only in the cloud stops when the internet drops, and says so. Without https a screen cannot reopen offline; https needs the cloud's venue domain or an own name, not yet tried with a real certificate authority. Card gateways and delivery apps need the internet |
| 7.24.2 | M | No lost/duplicated order on reconnect; visible sync status | done | sync/chaos.test, two-servers tests; idempotency keys; e2e/ordering "a lost answer does not order twice..." (reload and resend), "an allergy survives two screens..."; widgets/server-status; e2e/devices.spec offline reload shows the lost connection | A basket typed and not sent stays on its own device; others see only that it exists |
| 7.24.3 | M | No dependence on one main till | done | Browser tills against one server; payments/till.test "lets one of two tills take the same bill" | The venue server itself is a single point |
| 7.24.4 | M | Automatic backup, tested restore | done | deploy/nightly.sh (tests each backup, copies it away); deploy/test.sh; deploy/box/install.test; /settings/health | Copy away needs a drive or folder to be set |
| 7.24.5 | M | Encryption, MFA for managers, device revocation | done | sealed secrets; two-step sign-in the owner can require; recovery codes; device revocation (test/security); backups encrypted on the computer and away from it (deploy/box/install.test, deploy/test.sh); Settings, Health warns about an unencrypted disk; docs/INSTALL.md, Encryption | The database is encrypted only by the disk under it. BitLocker detection never ran on a real Windows |
| 7.24.6 | M | Card data never stored | done | Hosted gateway pages (api:payments/infrastructure), terminal external; no card columns in migrations | Shown by reading the code only; no test can name it |
| 7.24.7 | M | Data export at any time, incl. on leaving | done | operator: Settings, Subscription, Your data; leaving.test "hands over the records readable, without passwords, and nobody else’s" and "closes on the day"; zip.test (large groups) | Download tried by the test and the browser journey, never with a real large group |
| 7.24.8 | S | Self-hosted installer on mini-PC, updates with rollback, licence surviving long internet loss | done | deploy/install.sh, update.sh; deploy/test.sh (installs and updates without internet, takes back a version that does not start); deploy/box/install.test "goes back to the version before, database and all..."; signed licence: operator/two-servers.test, standalone.test "says so, and goes on selling" | The Windows installer has a CI workflow but no run of it was seen; not code-signed; never on a real mini-PC |
| 7.24.9 | S | Remote access for owners without router ports | done | Venue opens the line, cloud passes requests; sync.test, e2e/sync | Only for cloud-linked venues |
| 7.24.10 | S | Hybrid; switch cloud/local later | done | e2e/sync.spec (cloud to venue and "Move to the cloud"); apps/api/src/move.test (a venue without a cloud moves into one, with sales, books, files, invoice numbers); docs/INSTALL.md | Moving a venue without a cloud is two server commands and a file, done by whoever runs the servers, not a screen |
| 7.24.11 | S | Public API, webhooks, sandbox, scoped keys | done | Settings, Integrations (web:pages/console/integrations); /api/v1 with scoped keys, sandbox and signed webhooks; test/security/public-api.test; integrations/two-servers.test; e2e/integrations | No outside receiver ever called; keys are made in the cloud only; which plan includes it is not decided |
| 7.24.12 | S | UAE data hosting | partly | docs/HOSTING.md, deploy/hosting: setup, backups to object storage in the country, updates without a stop; tried on one machine with a stand-in store (deploy/box/ship.test.ts) | Nothing is hosted: the owner has not picked a host. Not tried on any cloud |
| 7.24.13 | S | Status page, uptime target | done | web:pages/public/status; operator/promises.test "counts announced work apart from down time, and says the target"; upkeep.test | Measured by the server itself, not from outside. Notices are written by hand |
| 7.24.14 | S | White-label and reseller console | partly | Reseller console: operator/resellers.test; what a reseller owes and its invoice: operator/promises.test "is its share of what it invoices..."; e2e/operator | The product a restaurant sees keeps its own name and logo |
| 7.24.15 | S | Update windows outside service hours | done | deploy/box/timing.test and install.test (night only, never with an open shift); deploy/test.sh "takes a new version by itself, never with a shift open" | By itself is off by default, and needs somewhere to serve signed versions. Windows not run |
| 7.24.16 | D | Spare till takeover under a minute | done | web:pages/pos/take-over; ordering/take-over.test (unsent items, once only; printers, drawer, terminal); e2e/devices.spec "a spare till carries on from one that broke, in under a minute" (times pairing to cash in the drawer) | Timed by a script (about 3 s), not by a person. A printer cabled to the broken computer is moved by hand; the guest screen is re-pointed by hand |

## 7.25 Onboarding, migration and commercial

| # | Tag | Item | State | Proof | What is missing |
| --- | --- | --- | --- | --- | --- |
| 7.25.1 | M | Set-up wizard by venue type: sample menu, tables, taxes, roles | done | web:pages/console/setup; setup/setup.test.ts, two-servers.test.ts; e2e/setup.spec.ts, opening.spec.ts | |
| 7.25.2 | M | Import menu, modifiers, recipes, suppliers, guests, gift cards, points, opening stock | done | web:pages/console/setup-imports; setup.test (each kind, sizes and extras, staff files and pay, undo); e2e/setup.spec.ts | |
| 7.25.3 | S | Importers for Foodics, Sapaad, Loyverse, Petpooja, Excel | partly | Loyverse item and Foodics product headings match by themselves (features/setup/columns.test.ts, docs/research/05-importers.md); Excel/CSV with column matching | No public description reachable for Sapaad or Petpooja, or for any customer, stock or supplier file of the four. No real export file tried |
| 7.25.4 | S | Parallel run and go-live checklist | done | go-live checks and daily totals beside the old till (pages/console/setup, setup-old-till); setup.test; e2e/setup.spec.ts | |
| 7.25.5 | S | In-app training, videos, practice mode | done | Practise mode (7.1.13), help on every menu page, and a ten-step guide for owner, cashier, waiter, cook and accountant that stays beside each page it opens (/guide, linked from the home page; web:features/guides; steps.test.ts; e2e/guides.spec.ts) | No videos (left out on purpose) |
| 7.25.6 | S | Support with published response times | done | Response times set under Our business and shown on Settings, Subscription: operator/promises.test "are shown to the seller’s customers"; e2e/operator; support access (support.test) | The times are the seller’s to choose; nothing measures whether they are kept |
| 7.25.7 | S | Trial without card; clear exit terms | done | operator: trial without card, plan and exit on Settings, Subscription; subscriptions.test "warns, then limits the office between services, then stops only new orders"; leaving.test "gives time to change one’s mind"; e2e/operator.spec.ts | The exit terms are the text on the screen, not a contract |
| 7.25.8 | S | Seasonal pause | done | operator: "Pause for the season"; subscriptions.test "stops new orders from its first day and ends the moment the owner says"; limits.test "gets nothing from a pause ended the same morning..." | No browser journey for the pause itself |
| 7.25.9 | D | Self-service one-day go-live for a cafe | done | sign-up, /setup; e2e/setup "a new café answers the guide, takes the sample menu and goes live" | Not timed with a real owner; nothing hosted |

## Customer requests (PLAN section 2)

"Proof met" = the plan's own Proof column has been shown by an automated test.

| # | Request | State | Code proof | Plan proof met? (test) | What is missing |
| --- | --- | --- | --- | --- | --- |
| 1 | Create and adjust menus | partly | e2e/catalog "builds a menu...", "happy hour and raises prices"; catalog.test | No. Nothing changes a price then checks till, QR and kitchen. Nearest: guest.test "refuses when the price the guest saw is not the price" | That journey |
| 2 | Automatic pictures for famous dishes | partly | console/menu-library; api:library; scripts/library-make-pictures.ts; library.test "gives ten well-known dishes a picture, both names, allergens and a recipe with no upload" (with approved pictures in storage) | Once the seller has filled the library | Until then dishes show their name alone: nothing is drawn by code |
| 3 | Own pictures: upload, auto-crop, replace | done | features/catalog/picture-field.tsx ("Take a photo"; tap the picture to replace it); console/menu-photos (several at once); api:library/application/photos.ts | Yes, on an emulated phone: e2e/library "an owner adds their own photos"; pictures.test | Never tried with a real phone camera. Logos and waste photos are not cropped |
| 4 | QR per table, printed and labelled, reissue | done | /print/table-cards; e2e/floor decodes every code and a reissued one; e2e/guest-rest "table cards carry the logo..." | Yes: e2e/floor "a new venue sets up its tables..." `expect(decodeQr(path, size)).toBe(card.url)` for every card, and new code | Yes: e2e/floor, e2e/guest-rest |
| 5 | Scan and pay: call waiter, split, tip, card/Apple/Google Pay, one bill | partly | api:ordering/guest, payments | Partly: e2e "two phones and a waiter at one table"; guest.test "pays my dishes, then a share, then the rest"; e2e "pays from the phone, with a tip" (practice gateway) | Apple/Google Pay and real Ziina/Stripe never tried |
| 6 | Preferences and allergies apply by themselves | done | ordering `guestForOrder`; guest.test "brings allergies once the phone is proven"; ordering.test "stops an allergen until a person confirms"; ordering/allergies.test "keeps the allergy and the note when everything moves to another table"; e2e/ordering "an allergy survives two screens..." | Yes: guest.test "brings allergies once the phone is proven" (`rejects ... code: 'allergy'`, "No onion" applied); ordering.test "stops an allergen until a person confirms" | - |
| 7 | Regular logged in on arrival in two taps | partly | Attach guest in order screen; /find-guest | No. Nothing timed | No lookup by QR; not two taps (More, Guest, type, pick) |
| 8 | Average monthly spend, visits, favourites, last visit | done | web:pages/console/guest-profile/overview.tsx | Yes: guests/domain/habits.test "spreads the spend over the months of their custom" `toBe(12_160)` | |
| 9 | Tell when a regular disappears | done | api:guests, page guests-slipping | Yes: rhythm.test "finds the usual gap" (1, 6, 30 day rhythms), "misses someone only when clearly past their own rhythm"; flows.test "is noticed once per silence" | |
| 10 | Most-ordered meals and drinks by hour, day, branch, beside profit | done | /reports items, hours, branches with profit_after_cost; till-to-reports.test "shows best sellers of one hour, beside what they earn"; e2e/insights | No. stock.test only `toMatchObject({ sold: 2 ... })` | Yes: till-to-reports.test |
| 11 | Recipes by weight, loss, sauces, packaging, exact cost | done | api:stock, /stock/recipes | Yes: stock/domain/domain.test "takes prepared items apart, with trimming losses at both levels", "scales for size ... packs only takeaway" | |
| 12 | Suppliers with prices, history, licences, orders, bills | done | api:purchasing | Yes: e2e/purchasing "orders what is low, receives it and enters the bill"; test/from-supplier-to-books | Sent by email or WhatsApp; real services never tried |
| 13 | Last bill / average of last 3 / weighted | done | stock costing settings | Mostly: stock.test "follows the chosen costing method" (885 average, 1_060 last bill); two-servers "keeps one weighted average". Not one set of bills through all three | One test with three answers |
| 14 | Net profit per dish and per channel; whole business | partly | /reports profit_dishes and profit_channels; /money/profit; till-to-reports.test | Partly: ledger.test "shows profit with the costs that go with the sales"; till-to-books | Partly: ties to the ledger on sales and cost; per dish is not after packaging, fees and overheads; one commission rate for all apps |
| 15 | Inventory: rooms, batch, expiry, deduction, counts, waste, expected vs actual | done | api:stock | Yes: stock.test "counts blind..." (`variance.missingFils toBe(4_000)`); e2e/stock | |
| 16 | Alert when meat under 5 kg | done | stock movements, purchasing suggestions; platform/notices (push, email, WhatsApp); stock/notice-kinds.test | Yes: stock.test "says at once that meat fell under 5 kg, once for each fall" and "names everything one sale takes under its level"; recall.test | Push, email and WhatsApp by each person's choice; never tried on a real phone or mail service |
| 17 | Cash flow and forecast | done | api:ledger/application/forecast.ts, /money cash-flow | Yes: ledger.test "records an expense ... warns before money runs short" (`nowFils 976_500` = `booksFils`) | |
| 18 | Venue types that switch features on | partly | pages, menu and endpoints of the packs follow the venue type (shared/lib/route.ts `venues`; api:segments/application/venue.ts); bar and shisha tabs on the till too (features/ordering/pos-header.tsx); e2e/segments "a plain restaurant sees none of the packs"; demo/venues.test | hotel | bakery | nightclub` (demo/venues.test.ts) | Night screens are claude/nightlife's | The office page for nights (/nights) is not tied to the venue type; see venue type section |
| 19 | Till, floor, printer, drawer, display, terminal, shifts | partly | till and shift e2e/payments; e2e/devices.spec; test/cash-to-drawer.test | No: never on real hardware |
| 20 | Every UAE authority | partly | uae-rules, tax, compliance, people | No "rule by rule" proof; rules not re-checked against official texts (PLAN section 3) | FoodWatch, real e-invoice provider, official re-check |
| 21 | Very simple setup | done | 7.25.1; e2e/opening.spec.ts | Not tried with a real owner |
| 22 | Cloud or own small server, one installer | partly | deploy/test.sh (install without internet, recover, update), deploy/box/install.test (the server connects its own bridge), sync recovery.test, swap.test | The Windows installer has a CI workflow but no run of it was seen |
| 23 | Your operator console | done | Console at /operator: customers, plans, invoices, support, messages, team, resellers; apps/api/src/modules/operator/*.test.ts | Yes: e2e/operator.spec.ts "a customer is signed up, takes a plan, is invoiced and pays" | Never run with a real customer or payment |
| 24 | No other system needed | partly | modules above | No proof defined | No proof defined. Real hardware, card terminal, e-invoice provider, delivery apps and hotel system are not connected |
| 25 | Order from table code without waiter | done | api:ordering/guest | Yes: e2e "two phones and a waiter at one table" (pizza, "No onion", note, sent, then on /pos/kitchen); guest.test "goes straight to the kitchen and onto the bill" and "waits for staff only where an ID has to be seen" | |
| 26 | Bookings by phone | done | api:inbox, call window | Partly: e2e/inbox "the phone rings on the host screen..." (known caller), change/cancel; inbox.test "turns an unanswered call into a to-do". Unknown number has no browser test or assertion of what is shown | Real phone system never tried |
| 27 | WhatsApp bookings and questions | done | api:inbox, /inbox | Partly: inbox.test "books a table by chat with buttons" (booking + one confirmation); reminder proven separately (reservations.test "sends each reminder once"); not one message to booking to reminder | Never tried against Meta |
| 28 | The venue's own layout of the room | done | modules/floor room data, widgets/floor-plan, /floor editor | Yes: floor.test "the room"; e2e/floor "the room is drawn...", "a wall is moved ... on a touch screen, in Arabic" | Not tried by a real owner on a real tablet |
| 29 | Pictures of the venue, areas and tables | partly | floor.picture, features/floor/pictures-panel.tsx | Yes for own photos: floor.test "pictures"; e2e/floor "photos of an area..." | Made pictures of the room: only the port is there, no image model is connected. Real photos come from each customer |
| 30 | Guest books on the layout, free or not, filters, held while deciding | done | guest/book, reservations/application/plan.ts | Yes: e2e/venue-booking; layout-booking.test "lets only one of many who tap the same table at once have it"; two-servers.test "picking a table" | Never used by a real guest |
| 31 | Minimum spend, deposit or full prepayment by table, time, party, event night | done | reservations/domain/spend.ts, booking settings | Yes: layout-booking.test "a minimum spend, a deposit or everything ahead"; spend.test | Online payment only tried with the practice gateway. Age questions and VAT on a kept fee want a lawyer's and tax agent's look |
| 32 | Guest's page after booking: table, pictures, map, calendar, move; staff move with a message | done | guest/booking, reservation dialog | Yes: e2e/venue-booking | The message reaches the guest as the usual "booking changed" message, with the words on their page |
| 33 | Order and pay ahead with the booking | partly | ordering/application/ahead.ts, reservations/application/ahead.ts, features/reservations/order-ahead.tsx, ahead-staff.tsx | Yes for the journey: order-ahead.test (paid first, held to the time, allergy, minimum spend, refunds by itself, cannot serve, alcohol held for ID, busy kitchen); e2e/venue-booking | A dish running out is not noticed by itself: staff say it on the booking. No review is asked after the visit. Refunds only tried with the practice gateway. Alcohol ahead and the tax moment want a lawyer and a tax agent |
| 34 | Join the waiting list from one's own phone by a code at the door | done | reservations onlineWait, guest/wait, booking settings code | Yes: queue.test; e2e/venue-booking | The page shows the turn by asking again every 15 seconds; no message is sent unless the host presses the usual one |
| 35 | Set menu, cake or bottle added while booking | done | booking rules aheadExtras, features/reservations/extras.tsx, order-ahead card | Yes: order-ahead.test; e2e/venue-booking | Paid on the screen after booking (after the deposit, where one is asked). Set menus that ask for several dishes in one step are left to the table |
| 36 | See the table before booking: sun or shade, noise, distance to the stage (E1) | done | floor area settings, features/reservations/table-facts.ts, table picker | Yes: table-facts.test; e2e/venue-booking | Sun hours are what the venue says, one stretch a day all year |
| 37 | A better table offered for a higher minimum spend (E2) | done | booking rules offerBetter, features/reservations/better-table.ts, table picker | Yes: better-table.test; e2e/venue-booking | "Better" means the table is marked as having a view and its price rule asks more |
| 38 | Told by message when a full time frees up; first to book has it (E9) | done | reservations/application/wanted.ts, inbox table_free, features/reservations/tell-me.tsx | Yes: wanted.test; e2e/venue-booking | Only cancellations and no-shows send it; the WhatsApp template has never been approved at Meta |
| 39 | Birthday or other occasion booked, paid extras, task list for staff (E8) | done | booking rules occasionTasks, application/occasion.ts, features/reservations/occasion-tasks.tsx | Yes: occasion.test; e2e/venue-booking | Flowers and music are paid ahead only if the venue makes them menu items |
| 40 | Surplus food sold cheaper for pick-up near closing (second sweep 38) | done | ordering/application/surplus.ts, /leftovers, /leftovers/<branch> | Yes: surplus.test; e2e/leftovers | Use-by and portions are typed by staff; not linked from the venue's public page yet; giving to a food bank is not logged |
| 41 | Large group or private event asked for from the booking page; quotation; deposit paid online | done | segments/application/private-requests.ts, /events/<branch>, quote page pay | Yes: private-requests.test; e2e/private-request | Online payment only tried with the practice gateway |
| 42 | Online booking while the venue's server is offline: a request answered by a set time, not an overbooking (272) | done | reservations/application/requests.ts, host screen, guest pages | Yes: two-servers.test; e2e/venue-booking (screens with a shaped answer) | Never tried with a real venue line down; the decline uses the ordinary cancellation message |

## Authorities (PLAN section 3)

"R1"/"R2" = docs/research/01 and 02. "Rules" = packages/uae-rules/src.

| Rule | State | Proof (code, test; start date and source) | What is missing |
| --- | --- | --- | --- |
| VAT: 5% included in menu prices | done | core/test/tax.test.ts:27, 33; tax/invoice.test.ts:60; guest/order/charges.test.ts (D1). R1 1.1 (2018). `VAT_RATE_BP` is a bare constant | No `validFrom`/source on the rate |
| VAT: numbered tax invoices | done | invoice.test.ts:77, 88; e2e/tax.spec.ts:10. `SIMPLIFIED_INVOICE_LIMIT` 2018-01-01, Art. 59; buyer address asked before payment above AED 10,000 (tax.test.ts:145; e2e/payments.spec.ts:296) | - |
| VAT: credit notes | done | tax/credit-note.test.ts:76, 104. R1 1.2 | - |
| VAT: records kept 7 years | partly | `RECORD_RETENTION` 2022-01-01; shown on closing an account (operator/application/leaving.ts); records kept | Nothing enforces retention or deletes after it |
| VAT: nothing can be deleted | done | invoice.test.ts:96; ledger.test.ts:149; tax.test.ts:258 (e-invoice delete refused) | Not checked table by table |
| VAT: return ready to file | partly | tax.test.ts, reverse-charge.test.ts, vat-payment-to-books.test.ts; /money/vat. `VAT_RETURN` 28 days (unclear) | Box 2 and the questions after box 14; layout not checked against FTA |
| E-invoicing: dates (AED 50m now; others appoint 31 Mar 2027, live 1 Jul 2027) | done | `EINVOICING` 2026-07-01, MD 244/2025, 66, 197/2026; readiness, tax.test.ts:258 | - |
| E-invoicing: company and government only, not walk-ins | done | tax.test.ts:258; einvoicing.ts `queue` | - |
| E-invoicing: ask "personal or company invoice?" | partly | features/ordering/bill-dialog.tsx (button; address, emirate, known companies); e2e ordering (split test) | Not asked, only a button |
| E-invoicing: send through accredited provider | partly | infrastructure/einvoice-provider.ts; tax/domain/ubl.ts, tax/einvoice.test.ts | Test provider only (screen says so); the XML is not yet sent by any provider |
| E-invoicing: supplier e-invoices straight into stock and costs | partly | purchasing/einvoice-bill.test.ts, tax/entities.test.ts; /einvoicing, Make a bill | A person checks and confirms each one, on purpose. Test provider only |
| Fees: Dubai and RAK 7%, hotels and licensed venues | done | `FEE_RULES` DXB 2019-07-01 Decree 27/2019 (unclear), DIFC 2025-01-01, RAK 2021-05-01 Law 3/2021; uae-rules/test/fees.test.ts:10, 21 | Suggested, owner must save it |
| Fees: Sharjah 10%, hotels | done | SHJ 2014-01-01 guidelines; fees.test.ts:10 | - |
| Fees: none for standalone restaurants | done | fees.test.ts:7, 26 | - |
| Fees: set per branch | done | tax.test.ts:66; /settings/charges | - |
| Fees: shown on the bill | done | receipt.tsx `doc.fee`; pages/print/bill; guest/order/bill.tsx | - |
| Fees: monthly statement per authority | done | tax.test.ts:66 (feeStatement); /money/fee-statement | - |
| Consumer: Arabic on the receipt with required details | partly | receipt.tsx (always both languages). Cabinet Res. 66/2023 (R1 1.2, R2 C1-C2) | Arabic option names print (receipt.tsx) but no test asserts them |
| Consumer: prices clear before ordering | partly | guest/order/checkout.tsx:102-108, 285 | Wrong VAT sentence; Send button amount leaves out service charge and fee when they are added on top |
| Consumer: no card surcharge | done | no such field in tax or payments contracts. R1 7.1 | No test, by absence |
| Service charge off by default, warning before on | done | `serviceChargeNeedsWarning` (no date/source field, comment only); tax.test.ts:66; /settings/charges | Rule is not dated |
| Food safety: temperature checks, limits built in | done | safety.ts `CHECK_RULES` (Dubai Food Code; no `validFrom`); compliance.test.ts:183, 301 | Check rules and limits carry no start date |
| Food safety: cleaning, pest, oil checks | done | safety.ts; e2e/compliance.spec.ts:52. Pest 30 days and oil "unclear" | Same: no start date |
| Food safety: delivery checks | done | receiving.ts 2019-01-01, DM Food Code; purchasing.test.ts:88; compliance.test.ts:412 | - |
| Food safety: certified person in charge | being built | licences.ts `pic_dxb`, `supervisor_ajm`, training items; on branch claude/people-rest: rota warning, compliance staff-certificates.ts, apps/api/test/staff-to-compliance.test.ts | Not yet joined. Rota warns only if the branch has someone certified; uses the plan, not attendance |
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
| Menus Abu Dhabi: hotel/licensed need healthy options | partly | healthy_option 2026-10-01 DCT Circ. 7/2026; uae-rules/test/menu.test.ts:17; catalog/domain/checks.ts warns | Warning only, not tested on a menu; `insideHotel` only, not "tourism licensed"; 50% children's rule absent |
| Menus: cannot publish with missing names or allergens | done | catalog.test.ts:93, 124 | - |
| Menus: calories worked out from recipes | partly | Dishes from the library get calories worked out from their recipe (packages/dish-library derive.ts; library.test "brings names, ... calories") | Typed items are not worked out, and a changed recipe does not change the calories |
| Menus: print-ready menu always available | done | /print/menu; catalog.test.ts:499; e2e/catalog.spec.ts:265 | - |
| Licences: about 30 kinds | done | licences.ts (86 entries, source + confidence each); uae-rules/test/compliance.test.ts:29-73 | Default `validFrom` 2020-01-01 for most, not a researched date |
| Licences: calendar, reminders from 90 days | done | calendar.test.ts:18; compliance.test.ts:105 | - |
| Licences: files attached | done | compliance.test.ts:83, 629 | - |
| Licences: ready list per emirate | done | compliance.test.ts:38; test/compliance.test.ts:44 | - |
| Tourism: permit required before an event is published | being built | `eventReadiness` (status.ts:155), compliance.test.ts:605; on branch claude/nightlife: application/events.ts publishEvent; nightlife.test "is refused while the DJ or event has no permit" | Not yet joined |
| Tourism/alcohol: alcohol blocked outside licensed hours | done | serving.ts; ordering.test.ts:686-735 | Hours are what the venue types |
| Tourism: age limits | being built | uae-rules nightlife.ts `doorAge` and its test; pos/door shows the age | Staff judge the age; requiring the ID at the door is on claude/nightlife |
| Alcohol 21+ by default (RAK 18) | partly | `SERVING.alcohol` 21 (no `validFrom`), `alcoholMinAge` RAK 18 (no date); R2 A1-A2; claude/nightlife: uae-rules nightlife.ts | The two disagree; no setting (R2 says 21 until circular seen). On claude/nightlife: the door uses 21, and 18 in RAK only when the owner confirms; serving rules unchanged |
| Alcohol: none in Sharjah | done | no_alcohol rule; serving.ts; catalog.test.ts:177; compliance.test.ts:549 | `validFrom` 2000-01-01 is a placeholder, no official text |
| Shisha: 18+ | partly | `SERVING.shisha` minAge 18, Cabinet Decision 24/2013 (no `validFrom`); claude/nightlife: application/shisha.ts | No age on the order line unless typed; no prompt at till. On claude/nightlife: starting a session needs an age tick |
| Shisha: on the premises only | done | serving.ts OFF_PREMISES | - |
| Alcohol/shisha: ID-check prompt | partly | guest phone shows "ID needed" and holds the order (guest-orders.ts:120); claude/nightlife: pos/door, pos/shisha | No prompt at the till or to the waiter accepting. On claude/nightlife: asked at the door and for shisha, not on the order |
| Alcohol/shisha: ID-check log | done | compliance.test.ts:590; ordering/id-check.test "is asked once per order, by the server too, and written into the compliance log"; e2e:183; /safety | - |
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
| Corporate tax: 9% above AED 375,000 | done | `CORPORATE_TAX` 2023-06-01 DL 47/2022, MD 131/2026; ledger/reports.test.ts (9% and relief) | - |
| Corporate tax: relief to AED 3m until end 2029 | done | corporate-tax.ts; ledger.test.ts:389 | Free-zone exclusion not handled |
| Corporate tax: profit report and working papers | done | /money/accounts CorporateTaxPaper; ledger.test.ts:389 | - |
| Unclear: is Dubai's 7% collected today? | partly | FEE_RULES `ask`, confidence unclear; charges page | Field is pre-filled 7% with "rate is not clear"; the 2026 waiver is never mentioned or asked |
| Unclear: VAT on the fee; fee on service charge | done | `fee_questions` refusal; tax.test.ts:66; e2e/tax.spec.ts:10 | - |
| Unclear: rates in Ajman, Fujairah, UAQ | done | `noDefault`; tax.test.ts:104 | Only hotels get any prompt |

## Venue types (PLAN section 4)

**Does venue type switch features on? No.** `venueTypes` is read only by compliance (licence list, check times, cleaning tasks; `packages/uae-rules/src/licences.ts:1457`, `safety.ts:263-347`), by the midnight rule for shisha cafes (api:compliance/application/serving.ts:56), by the branch form and the company list. No screen, menu entry or endpoint is shown or hidden by it. Alcohol and shisha are gated by the licence switches, not the type.

| Row | Feature | State | Proof | Missing |
| --- | --- | --- | --- | --- |
| Every venue | till, floor plan, kitchen screens, table QR order+pay, menu, guests+loyalty, reservations, suppliers, stock, recipes, accounting, cash flow, VAT, staff+payroll, compliance | done | e2e specs per module | |
| Every venue | dish library | done | console/menu-library; e2e/library.spec.ts; library.test.ts | Drawings, not photos |
| Every venue | reports | done | /reports; till-to-reports.test; e2e/insights | - |
| Every venue | owner's phone view | done | features/insights/dashboard.tsx on home; e2e/insights "an owner sees the day on a phone..." | - |
| Every venue | Arabic and English | done | shared/i18n/texts.test.ts; Arabic e2e runs | |
| Restaurant | courses | done | order screen course/hold/fire; ordering.test "holds a course until it is fired" | |
| Restaurant | seats | done | seat picker; "splits by seat, by item and by amount" | |
| Restaurant | sections | done | /waiter-sections; floor.test | |
| Restaurant | waitlist | done | e2e/reservations "...waiting list" | |
| Restaurant | set menus | done | selling.test "builds a set menu from its steps" | |
| Restaurant | iftar and brunch packages | partly | iftar sittings (reservations.test), set menus. brunch and buffet per person with child prices and time limit (counter.test; demo/brunch.ts) | No iftar package with its own price per person |
| Cafe/bakery | fast counter mode | done | /counter; e2e/payments "sells a coffee for cash" | |
| Cafe/bakery | cup sizes, milk swaps | done | sizes/options; e2e/ordering "one with oat milk" | |
| Cafe/bakery | name on cup | done | pos/counter CupName; cup labels; cafe-rush.test; e2e/segments.spec.ts | Label printer never tried |
| Cafe/bakery | stamp card | done | guests flows.test "earns and gives back points and stamps" | |
| Cafe/bakery | sale by weight | partly | grams typed in item sheet (e2e/ordering steak 350 g). pos/weigh, bakery.test | Practice scale only |
| Cafe/bakery | pre-orders | done | takeaway time; guest.test "keeps a later order from the kitchen". console/bakery; bakery.test; e2e/segments.spec.ts | Bakeries only |
| Bar | open tabs with card held | partly | pos/bar; nightlife.test "opens by name or card..."; e2e/nightlife | The hold is a typed approval code; no terminal |
| Bar | pours in ml | done | recipes in ml | |
| Bar | open-bottle counting | partly | `bottleQty` in count page (stock/count/page.tsx:207) | No test names it |
| Bar | happy hour | done | catalog.test "happy hour only while it is on" | |
| Bar | repeat round | done | order dialog; ordering.test "repeats the last round unsent" | |
| Bar | ID log | done | /safety ID check; compliance.test "logs ID checks" | |
| Nightclub | guest list, door check-in and headcount, VIP tables, minimum spend meter, bottle packages, entry charge, promoter commission | done | pos/door, pos/vip, /nights, features/nightlife/packages.tsx; nightlife.test (door, shortfall, "sells a package in one go..."); e2e/nightlife | Faults: no drink credit without a wristband number; a drink token takes a whole bottle |
| Nightclub | trading day ends after midnight | done | branch closing hour; till.test "keeps a trading day together past midnight" | |
| Shisha | flavours, coal rounds, session time, seat limit per permit | done | pos/shisha; nightlife.test "keeps to the seats of the permit..."; e2e/nightlife | - |
| Cloud kitchen | several brands from one kitchen | done | brands and per-brand menus; brand on kitchen tickets and packing bags (test/brands-one-kitchen.test; segments/counter.test) | - |
| Cloud kitchen | delivery apps in one queue | partly | pos/apps; channels/orders.test; e2e/channels | Practice driver and typed orders only; no real app connected |
| Cloud kitchen | packing station | done | packing station; counter.test "does not let a bag leave with anything missing"; e2e/segments.spec.ts | - |
| Hotel/beach | room charge | partly | pos/room, console/hotel; hotel.test; e2e/segments.spec.ts | Practice hotel system only |
| Hotel/beach | hotel fees | done | fee settings, `insideHotel`; tax.test | |
| Hotel/beach | day passes | done | console/beach, guest/beach-book; hotel.test; beach-online.test; e2e/segments.spec.ts | - |
| Hotel/beach | sunbed map | done | console/beach; hotel.test "sells a sunbed once..."; e2e/segments.spec.ts | - |
| Catering/food truck | quotes | done | console/catering, print/quote, guest/quote; catering.test; quote-send.test; e2e/segments.spec.ts | - |
| Catering/food truck | deposits | done | console/catering-event; catering.test "keeps every version and invoices in parts..." | - |
| Catering/food truck | event pick lists | done | console/catering-event plan lists and ingredients; catering-to-stock.test; e2e/segments.spec.ts | - |
| Catering/food truck | pop-up branch for a day | done | a branch for a day; counter.test "opens a branch for a day and closes it again"; e2e/segments.spec.ts | - |
| Groups | central menu | done | one menu for chosen branches, branch prices | |
| Groups | central kitchen | done | /kitchen-orders, transfer prices, production plan; groups.test; e2e/segments.spec.ts | - |
| Groups | transfers | done | stock two-servers "moves stock ... and back" | |
| Groups | royalty | done | franchise terms and monthly fees; groups.test "owes its fees on net sales of the month..."; e2e/segments.spec.ts | - |
| Groups | branch comparison | done | /reports branches and why_branches; insights/domain/branches.test.ts; e2e/insights "two branches are not compared before each has traded a week" | Staff cost, waste and rent are not among the causes |
| Controls | manager PIN for voids and discounts | done | ordering.test "needs a manager after sending"; e2e/ordering | |
| Controls | blind cash count | done | till.test "is counted blind" | |
| Controls | log of every drawer opening | done | test/cash-to-drawer.test (`devices.drawer_opened`); devices.test | Never on real hardware |
| Controls | no deleting | done | ledger.test "cannot be unbalanced or changed"; invoice.test | |
| Controls | patterns flagged (voids after bill, repeated reprints) | done | home and alerts; till-to-reports.test "shows sales, profit and what needs attention", "told each thing once"; e2e/insights | - |
| Setup 1 | name, emirate, type, hotel or not, licence and tax numbers | partly | sign-up; /setup business step (licence number, TRN); e2e/setup | The guide does not ask whether the venue is inside a hotel |
| Setup 2 | fills in fees, roles, tables, licence calendar, food checks | done | guide steps charges, tables, team, licences (e2e/opening.spec.ts); licences and checks automatic | |
| Setup 3 | menu: Dish Library, import, or type | done | e2e/opening.spec.ts (library), e2e/setup.spec.ts (sample, import), e2e/library.spec.ts | Import from a named old system: see 7.25.3 |
| Setup 4 | print table QR cards | done | e2e/floor | |
| Setup 5 | connect printer, drawer, terminal | partly | e2e/devices (printer, drawer); apps/bridge/test/installer.test | Only a test terminal. Nothing on real hardware |
| Setup 6 | practise mode, then go live | done | e2e/opening.spec.ts; practice.test.ts, setup.test.ts | |
| Setup note | suppliers, recipes, accounting added later | done | stock.test "leaves a cafe without recipes completely alone"; ordering.test "needs no setup" | |

## The ten most important gaps for a venue that wants to open tomorrow

In order. "Reproduced" means it was run; the others were found by reading the code.

1. **There is nothing to open on.** `main` does not hold the till, the kitchen, stock or the books, nothing is hosted, and a venue's own server cannot be installed without internet (`deploy/compose.yaml` needs an image `docs/INSTALL.md` does not ship). Why: without a running, released system none of the rest matters.
2. **Nothing prints, no drawer opens, no card terminal gets the amount.** On `claude/devices` printing and the drawer exist, but no call from the till to the receipt printer or terminal was found. Why: a counter cannot serve a queue without a receipt and a drawer.
3. **Allergy warnings can be lost.** Moving or merging tables drops the table's allergies and a nut dish is then accepted (reproduced); a ticket with an allergy can be made ready line by line without "I saw the allergy" (reproduced); the "Guests, allergies and notes" window can save old data over a newer allergy. Why: someone can be harmed.
4. **Pre-orders can disappear.** A ticket sent more than 18 hours before it is due never shows on the kitchen screen (reproduced with an order two days ahead), and no staff screen shows when a pre-order is due. Why: a paid-for order is not cooked.
5. **Money and legal figures go wrong.** Gift cards and store credit take no money and book no liability; prepaid passes cannot be used; the till's company form has no address, so an invoice over AED 10,000 with a TRN is refused; every guest ordering by code at a VAT-registered venue is told "5% VAT is added" on prices that include it (reproduced). Why: wrong books and wrong statements to guests from the first day.
6. **A non-technical owner setting it up alone.** The guide, sample menu, dish library and practise mode are there (e2e/opening.spec.ts), but nobody without training has tried them, and there is still no password reset. Why: a forgotten password locks the owner out.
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
| 7 | Reservation settings: "Taking the money is not part of this screen yet" | The guest booking page announces "Deposit requested". Fixed on claude/guest-money: the guest pays it there |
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
| Menu item, picture | "Pick from the dish library (coming soon)" | No library on this branch. Fixed on claude/dishes: the button opens the library |
| Till settings | Card terminal "Connected: the till sends the amount" | No terminal driver on this branch |
| Stations | A printer's address "for ticket printing" | Nothing prints on this branch |
| Gift cards and passes | Passes can be issued, "paid for in advance" | A pass cannot be used and no payment is taken. Fixed on claude/guest-money |
| Guest campaigns | Channel "Email" | Nothing sends email |
| Branch settings | Status "Paused" | Nothing reads it: the branch keeps selling. Fixed on claude/guest-money: it stops selling and says so |
| Devices | Device kind "Door and entry" | No door screen on this branch |
| Branch, venue features | "age checks and alcohol reports" | No alcohol report, no age prompt |
| Guest booking page | "Deposit requested" and a no-show fee | No way to pay it; no fee is charged. Fixed on claude/guest-money |
| Guest code ordering | "5% VAT is added" | Prices already include VAT |
