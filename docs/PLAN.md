# MubinFlow F&B: the plan

Written 1 January 2027. This is the plain-language plan. The technical design is in [ARCHITECTURE.md](ARCHITECTURE.md), the vocabulary in [GLOSSARY.md](../GLOSSARY.md), and the evidence in [research/](research/).

## 1. What we are building

One system that runs a UAE restaurant, café, bar, nightclub, cloud kitchen, bakery, shisha café or hotel outlet from the front door to the accountant. It replaces the till, kitchen screens, QR menu, reservations book, loyalty app, stock system, accounting package, payroll sheet and licence-renewal folder.

It is sold per branch per month in the cloud, or installed on a small server in the venue. Both are the same product.

### Who uses it

| Person | What they do in it |
|---|---|
| Guest | Scans the table, sees the menu in Arabic or English, filters allergens, orders, splits, tips, pays |
| Waiter | Sees the floor, takes orders by seat, gets told a regular has arrived and what to avoid |
| Cashier | Opens and closes the till, takes payment, prints the invoice, opens the drawer |
| Chef and barista | See their own station's tickets, with allergies in red, and mark items ready or sold out |
| Store keeper | Receives deliveries, counts stock, gets low-stock alerts, sends orders to suppliers |
| Host or door staff | Bookings, waitlist, guest list, ID check, how many people are inside |
| Manager | Approves voids and discounts, rota, food-safety checks, licence renewals |
| Owner | Sees sales, true profit, cash flow and alerts for every branch on a phone |
| Accountant | Ledger, VAT return, supplier balances, payroll file |
| You | Create customers, set plans, give support, see who needs attention |

## 2. Your requests, traced

Nothing counts as done until the proof in the last column has been run.

| # | You asked for | What gets built | Proof |
|---|---|---|---|
| 1 | Create and adjust menus | Menus by brand, branch, channel and time of day; sizes, add-ons, combos; draft then publish; happy hour; sold-out everywhere at once | Change a price, see it on till, QR and kitchen |
| 2 | Automatic pictures for famous dishes | Dish Library: pick "Margherita" and get the picture, Arabic and English names, allergens and a starter recipe | Add 10 known dishes with no photo upload |
| 3 | Their own pictures | Upload, auto-crop, replace at any time | Upload from a phone |
| 4 | QR per table, printed and labelled | Table cards with table name and logo, ready to print; codes can be reissued | Print sheet, scan each code |
| 5 | Scan and pay at the table | Call waiter, split, tip and pay by card, Apple Pay or Google Pay, on the same bill the waiter sees | Two phones and a waiter on one table |
| 6 | Regulars' preferences and allergies apply by themselves | Guest profile with preferences. "No onion" is applied to the order. An allergy warns the waiter and prints in red in the kitchen | Regular orders a dish containing their allergen and it is stopped for confirmation |
| 7 | Regular number, logged in on arrival | Attach by phone number, regular number or QR in two taps | Timed at the till |
| 8 | Average monthly spend | On the profile, with visits, favourites and last visit | Matches a hand calculation |
| 9 | Tell them when a regular disappears | Compares each guest with their own rhythm. Someone who came weekly is flagged after about two weeks; someone monthly is not | Simulated guests with different rhythms |
| 10 | Most-ordered meals and drinks | Best and worst sellers, food and drinks apart, by hour, day and branch, next to profit per item | Matches raw orders |
| 11 | Ingredients by weight and exact cost | Recipes in grams and ml, with trimming loss, sauces and doughs made in-house, and packaging | Worked examples checked by hand |
| 12 | Suppliers registered with prices | Supplier records, price lists, price history, licence expiry, orders, deliveries, bills | Full order-to-bill run |
| 13 | Cost from the last bill or average of the last 3 | Choose last bill, average of last N bills (default 3) or weighted average, for the whole business or per ingredient | Same bills, three methods, three known answers |
| 14 | Net profit | Per dish and per channel, after VAT, fees, ingredients, packaging, delivery-app commission and card fees. Whole-business profit after rent, wages and expenses | Ties to the ledger |
| 15 | Inventory in detail | Stock by store room, batch and expiry; automatic deduction on every sale; counts; waste; expected against actual | Sell, count, see the gap |
| 16 | Alert when meat is under 5 kg | Level per ingredient, message to the right person, ready-made supplier order | Sell until it crosses 5 kg |
| 17 | Monitor cash flow | Cash, bank, card money on its way, supplier and rent dues, post-dated cheques, wages, VAT, and a forecast | Ties to the ledger |
| 18 | Restaurants, cafés, bars, nightclubs, anything F&B | Venue types that switch features on: see section 4 | One demo branch of each type |
| 19 | The cashier's machine, tables and bills | Till app, floor plan, receipt printer, cash drawer, customer display, card terminal, shift open and close | Tested on real hardware with you |
| 20 | Every UAE authority | Section 3 | Rule by rule |
| 21 | Very simple setup | Guided setup: answer a few questions and get tables, menu, roles, taxes and licence calendar filled in | First order taken by someone who has not seen it before |
| 22 | Cloud, or their own small server | One installer, same features | Installed on a clean machine with the internet unplugged |
| 23 | You sell it to restaurants | Your own console: customers, plans, trials, support access | Create a customer and sell |
| 24 | No other system needed | Everything above, with the exceptions in section 7 | |
| 25 | Order from the table code without waiting for a waiter | The guest scans, customises each item, writes a note and sends. The order goes straight to the kitchen and onto the table's bill. Holding orders until staff accept them is an option, off by default. It switches itself on only where an ID check is needed, such as alcohol | From a phone: customise, add a note, send; the kitchen screen shows it with nobody touching it |
| 26 | Bookings by phone | When the phone rings, the screen shows who is calling, their past visits, allergies and bookings. Book, change or cancel from that window. Missed calls become a to-do with a ready reply | Simulated call from a known and an unknown number |
| 27 | Bookings and questions on WhatsApp | WhatsApp messages arrive in one shared inbox, linked to the guest. Staff reply, book or send the menu from there. Simple booking requests can be answered automatically | A message becomes a confirmed booking with a reminder |
| 28 | Every venue pays with its own company | The venue enters the keys of its payment company and card machine; money goes straight to its account. All companies used by UAE restaurants are offered, also as a QR for one bill | Each driver passes the shared test; later with a real account |
| 29 | Choose the table on the venue's layout | The guest opens the calendar, picks the time, sees the venue's own plan with free and taken tables, smoking, non-smoking and outdoor areas, and books that table | Two guests can never get one table |
| 30 | Minimum spend paid when booking | Rules by table, area, day and party size: minimum spend, deposit or nothing. Paid online, taken off the bill | Money agrees from booking to VAT return |
| 31 | Layout with pictures of the venue | Plan editor, photos per venue, area and table, pictures made by an image model from the venue's photos, approved by the owner | The owner draws a real room alone |
| 32 | The guest's own account | One sign-in by code, apart from the management's: name for the table, mobile, e-mail, bookings, orders, preferences | One guest, one profile |
| 33 | Prices changed at any time by who has the right | At once or for later, one or many, on every channel together, with a record of who did it | No channel shows an old price |
| 34 | High-end look, last | After every function is proven: one theme, all screens, all pictures from an image model | The owner approves each screen |
| 35 | The menu follows the stock by itself | Switch per branch, off by default: what cannot be made or is not in stock leaves every menu at once, also a single choice such as Diet Coke, and comes back with the delivery | Last can sold: gone from another guest's phone without reloading |
| 36 | One public link for the restaurant's Instagram page | Name and mobile are enough: see tables with seats, indoor or outdoor, smoking or not, book, order, buy, see own bookings. WhatsApp is only a button there | Works inside Instagram's browser |

The full list behind this is the [298-item checklist](research/03-competitors-and-feature-checklist.md#7-master-feature-checklist): 122 must-haves, 148 expected, 28 that set us apart. Each build package is checked against its part of that list.

## 3. UAE authorities: what the system has to do

Every number lives in a dated rules table by emirate, so a change in the law is a data update, not a rebuild.

| Area | What the rules ask for | What the system does |
|---|---|---|
| **VAT** (FTA) | 5% included in menu prices; numbered tax invoices; credit notes; records kept 7 years | Correct invoice every time, VAT return ready to file, nothing can be deleted |
| **E-invoicing** (MoF) | Live today for businesses at AED 50m revenue or more. Everyone else appoints a provider by 31 March 2027 and goes live 1 July 2027. Covers company and government customers, not walk-in diners | Asks "personal or company invoice?", sends company invoices through an accredited provider, receives supplier e-invoices straight into stock and costs |
| **Municipality and tourism fees** | Dubai and RAK 7%, Sharjah 10%, for hotel outlets and, in Dubai and RAK, licensed venues. None found for ordinary standalone restaurants | Fee set per branch, shown on the bill, monthly statement for the authority |
| **Consumer protection** | Receipt in Arabic with required details; prices clear before ordering; no card surcharge | Arabic always on the receipt; no surcharge feature exists |
| **Service charge** | Old official statements say hotels only | Off by default, with a warning before it can be switched on |
| **Food safety** (Dubai Municipality, ADAFSA, other municipalities) | Temperature, cleaning, pest, oil and delivery checks; certified person in charge; supplier approval; traceability | Scheduled checks on a tablet, limits built in, corrective action required, records that cannot be back-dated, one-screen inspection pack, batch recall |
| **Menus** | Dubai: Arabic and English, allergens and non-halal items marked. Abu Dhabi: calories on every menu from 1 June 2027; hotel and tourism-licensed outlets need healthy options | Cannot publish with missing names or allergens; calories worked out from recipes; a print-ready menu is always available, because a QR-only menu may not satisfy Dubai's printed-menu rule |
| **Licences and permits** | About 30 kinds: trade licence, food permit, civil defence, CCTV, alcohol, shisha, outdoor seating, DJ and events, music, staff health cards, training | One calendar with reminders from 90 days out, files attached, ready list per emirate |
| **Tourism departments** | DJ and entertainment permits, alcohol hours, age limits | Permit required before an event is published; alcohol blocked outside licensed hours |
| **Alcohol and shisha** | 21 and over by default (RAK reported as 18 since 2026); none in Sharjah; shisha 18 and over, on the premises only | ID-check prompt and log; features switched off where not allowed |
| **Labour** (MOHRE) | Since June 2026 wages are due on the 1st of the following month; overtime, leave and end-of-service formulas; outdoor and rider rules | Rota, attendance, payroll, wage file for the bank, end-of-service balance, warnings before deadlines |
| **Plastics** | Single-use plastic cups, lids, cutlery, plates and foam boxes banned across the UAE since January 2026 | Warns when a banned item is ordered from a supplier |
| **Privacy** (PDPL, TDRA) | Consent for personal data; allergies count as sensitive health data; marketing hours and opt-out | Separate allergy consent, erase and export on request, messages only in allowed hours, data kept in the UAE by default |
| **Corporate tax** | 9% above AED 375,000 profit; small-business relief up to AED 3m revenue extended to the end of 2029 | Profit report and working papers |

**How sure we are.** Government websites could not be opened from this workspace, so most rules were read through search extracts and are graded for confidence in the research files. Before the first paying customer:

1. I re-check every rule against the official document.
2. A UAE tax agent signs off the invoice, fee and VAT settings.
3. A lawyer confirms the payment set-up, alcohol features and privacy wording.

**Still unclear, so the system asks instead of assuming:**

- Whether Dubai's 7% is being collected today. It was waived in 2026 and no official end date was found.
- Whether VAT is charged on the municipality fee, and the fee on the service charge. On a AED 100 order this moves the total between AED 122.50 and 123.59.
- Fee rates in Ajman, Fujairah and Umm Al Quwain.
- Whether a refundable deposit on a container (keg, crate, gas bottle) carries VAT. The system books what the supplier's bill says. For the tax agent.

## 4. What is in the box

**Every venue:** till, floor plan, kitchen screens, table QR ordering and payment, menu, dish library, guests and loyalty, reservations, suppliers, stock, recipes and costing, accounting, cash flow, VAT, staff and payroll, compliance, reports, owner's phone view. Arabic and English throughout.

| Venue type | Added for it |
|---|---|
| Restaurant | Courses, seats, sections, waitlist, set menus, iftar and brunch packages |
| Café and bakery | Fast counter mode, cup sizes and milk swaps, name on cup, stamp card, sale by weight, pre-orders |
| Bar | Open tabs with a card held, pours in ml, open-bottle counting, happy hour, repeat round, ID log |
| Nightclub | Guest list, door check-in and headcount, VIP tables, minimum spend meter, bottle packages, entry charge, promoter commission, trading day that ends after midnight |
| Shisha | Flavours, coal rounds, session time, seat limit per permit |
| Cloud kitchen | Several brands from one kitchen, delivery apps in one queue, packing station |
| Hotel outlet and beach club | Room charge, hotel fees, day passes, sunbed map |
| Catering and food truck | Quotes, deposits, event pick lists, pop-up branch for a day |
| Groups and franchises | Central menu, central kitchen, transfers, royalty, branch comparison |

### Controls that stop money leaking

Manager PIN for voids and discounts, blind cash count, log of every drawer opening, no deleting, patterns flagged (voids after the bill was printed, repeated reprints).

### Setup

1. Business name, emirate, type of venue, inside a hotel or not, licence and tax numbers
2. The system fills in fees, roles, table layout, licence calendar and food-safety checks for that answer
3. Menu: pick from the Dish Library, import from Excel or the old system, or type it
4. Print the table QR cards
5. Connect printer, drawer and card terminal
6. Practise mode, then go live

Suppliers, recipes and accounting can be added later without stopping sales.

## 5. Competitors

| Who | Price per month, before VAT | What to know |
|---|---|---|
| Foodics | AED 199 / 375 / 556 per branch | The one everyone compares with. Poor support reviews (2.2 out of 5 on Trustpilot) |
| delEat (Dubai) | AED 149 to 1,199 per outlet | Closest to your idea: claims 48 modules. No self-hosting; says e-invoicing is "coming soon"; no independent reviews found |
| Syrve | AED 250 to 450 per till | Strong stock control |
| CompuCash | AED 300 to 500 | Sells to nightclubs |
| Petpooja | from about AED 125 | Low price |
| Supy + Eat App | about AED 918 + 584 | Stock only, reservations only. No till |

Prices were read from search extracts and need re-checking before use in sales material.

**A venue that buys the best separate tools pays about AED 2,058 a month** (Foodics, Supy and Eat App), before accounting, payroll and payment fees.

**Where we win**

1. The whole suite on the venue's own server. We found this only from enterprise vendors, Odoo and basic one-time licences.
2. Real nightclub features inside the till
3. Checking delivery-app payouts. One Dubai group's invoices showed 27% to 35% commission, sometimes charged on the price before discount
4. Regulars who are recognised all the way to the kitchen ticket
5. E-invoicing ready before the 1 July 2027 deadline
6. Price per branch, with no charge per till or user

**What can beat us:** breadth without reliability. Reviews punish bugs and slow support more than missing features. That is why the build order below finishes the till first and tests it hardest.

**Suggested price** (my judgement, to be tested with owners): Start AED 149 to 199, Restaurant 399 to 499, Complete 799 to 999, nightlife pack 399 to 699 on top. Self-hosted at the same yearly price plus AED 1,500 to 3,500 for setup.

## 6. How it gets built

**Decided by you on 1 January 2027**

| Question | Answer | What it means |
|---|---|---|
| Does a venue's own server also sync with the cloud? | Yes, and the venue keeps working without a connection | Every record is built to sync from day one. The venue's own server is in charge of that branch's sales |
| What stands on the counter? | A Windows touch PC, or whatever they already have | Everything runs in a browser. A small helper program connects printers, drawer and card machine |
| Who is first? | All venue types | No type is postponed. Each is tested before the pilot |

**The rule for "done":** tested, proven, and merged to `main` with every check green. Anything else is reported as not done.

The lead session designs and reviews. Sub-sessions build the packages. Each gets a written brief, its part of the checklist, its own folder and its own proof to deliver. Nothing is merged until the lead session has run it.

| Stage | Packages (each is one sub-session) | At the end you can |
|---|---|---|
| **0. Foundation** (lead session) | Project skeleton, money and tax engine, database, logins and permissions, audit trail, design system, one finished example module for the others to copy | See the login and setup screens |
| **1. Core** (8 in parallel) | Menu · Orders and kitchen · Tables and reservations · Guests and loyalty · Suppliers, stock and recipe costing · Invoices, VAT, accounting and cash flow · Staff and payroll · Licences and food safety | Run a sale from order to profit |
| **2. Front line** (7 in parallel) | Till, payments and shifts · Table QR and online ordering · Phone calls, WhatsApp and bookings inbox · Bars and nightclubs · Printers, drawer, terminal and offline mode · Delivery apps and payout checks · Dashboards and alerts | Run a full evening in a demo venue |
| **3. Ready to sell** | Setup wizard and imports · Your operator console · On-site installer, backup and updates · Security review, load test, Arabic and accessibility checks | Install it at a first customer |
| **4. Pilot** | One or two real venues, running beside their current till first | Sell |

Each package ships with its test results, screenshots in both languages and a short note of anything left open.

## 7. What no software can remove

"One system only" holds for everything the venue's staff touch. These outside parties remain because the law or the market requires them:

| Who | Why | Needed from you |
|---|---|---|
| A payment company | Card money must go straight to each restaurant's own account. If we held it, we would need a Central Bank licence. Start with Ziina and Stripe, then Network International for terminals | Test accounts |
| An accredited e-invoice provider | Only accredited providers may transmit to the tax authority | Choose one; about 90 are listed |
| Dubai Municipality's FoodWatch | Records must be kept there and no public connection was found | A meeting with them. Until then we prepare the records for entry |
| Delivery apps | Each approves partners itself. Talabat, Deliveroo, Careem and Keeta have a route; nothing public found for noon and Smiles | Partner applications, as early as possible |
| WhatsApp and SMS | Need a registered business sender. Each restaurant connects its own WhatsApp number | Company account with Meta, and a UAE SMS provider |
| The phone company | Caller pop-up needs a phone line that can announce calls: an internet phone system, or a phone with our helper app | Which phone systems your first customers use |

**Pictures.** Deliveroo bans AI-made menu photos and Talabat's UAE guidance rejects fully AI-made ones. So each picture is labelled as own photo, licensed photo or AI image, and AI images never go to those apps. They are fine on your own QR menu.

## 8. Main risks

| Risk | What we do |
|---|---|
| Too wide, too shallow | Till, kitchen, payment and stock are finished and tested before extras |
| Internet failure at peak time | Offline working is designed in from the start and tested by pulling the cable |
| A rule is wrong or changes | Dated rules table, official re-check, professional sign-off |
| Waiting for partner approvals | Apply early; payout checks work from downloaded statements with no approval needed |
| Hardware surprises | Short list of tested devices; buy one set before the pilot |
