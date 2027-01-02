# Audit 3: a nightclub, a beach club and a one-person café, each to the closed books

Played on 2 January 2027 on `claude/stage-4` 4199c6a4 plus the booking-allergy change (`claude/audit` 4fdec734), through the real server and browser. Nothing was fixed. One reader played each day; the full records are below.

**The branch was green:** lint, typecheck and build passed, `vitest` 2334 of 2334, `pnpm e2e` 199 of 199.

**The money agrees.** On all three days sales, VAT, drawers, ledger, trial balance and profit matched the expected figures to the fil. The exceptions: stock off by AED 0.01 (café, nightclub); one drawer 0.08 over from an unrounded cash refund (fault 10); the hotel's balance showing 0.00 on the customer accounts page (fault 8); two column totals that do not add (fault 14).

## Faults, worst first

Day 1 is the nightclub, day 2 the beach club, day 3 the café. All were reproduced by the day's reader. I confirmed in the code the causes of faults 1, 2, 3, 7, 9 and 10, without replaying them.

| # | Fault | How to see it | Module | Day |
| --- | --- | --- | --- | --- |
| 1 | A bill can be paid from a room's package with no manager approval, unlike every other pay-later method | As cashier: open bill, Charge to a room, room with a package, "Take from the package" | segments | 2 |
| 2 | A drink token makes a whole bottle free after a comp on it was refused by the manager's money limit | Comp a bottle over the limit (refused), then "Use token" on the same line | nightlife | 1 |
| 3 | Entry money "for drinks" is lost when a guest is let in without a wristband number | Cover with drink credit; leave the wristband field empty at the door | nightlife | 1 |
| 4 | Online beach booking shows prices without service charge and fee: 150.00 shown, 176.56 charged | `/beach-book/<branch>` with charges added on top | segments | 2 |
| 5 | A guest can order a sunbed or cabana from a table code: charged, not booked, so it can be sold twice | Open a sunbed's `/t/<code>`, add Cabana, Send | ordering, segments | 2 |
| 6 | A guest's table order makes no sound or badge on counter, till or tables screens | Stay on `/pos/counter`; order from a table code on another phone | ordering, till | 3 |
| 7 | Eggs and peanuts read "allergen.eggs" and "allergen.peanuts" in stock and recipes | `/stock`, Add ingredient, Allergens | stock | 3 |
| 8 | The hotel has no account: nothing under Customer accounts, no statement, no screen to record its payment | Pay a bill from a package, open Money > Customer accounts | segments, ledger | 2 |
| 9 | After midnight the day report and payments open on the new date, empty; a new expense gets that date too | At 03:30 open Money > Shifts > Day report, and Payments | payments, ledger | 1 |
| 10 | A cash refund is not rounded to the coin ("Hand the guest AED 341.33"), so the drawer cannot balance | Refund a bill paid in cash where the amount has odd fils | payments | 2 |
| 11 | Z and day reports say "Moved to the safe 0.00" after money went to the safe at closing, and show no difference or reason | Close a shift with an amount in "Move to the safe" | payments | 2, 1, 3 |
| 12 | The A4 tax invoice prints 1 x 22.00 = 31.00: size and milk are missing from the unit price | Sell a Large oat flat white, print on A4 | tax | 3 |
| 13 | The guest's bill lines do not add to its total, and the till shows no charges at all | Table code with service charge and fee; open the bill on phone and till | ordering, payments | 2 |
| 14 | Money columns do not add up: sales "By day" 3,756.98 against total 3,756.93; invoices Excel lacks service and fee | Reports > Sales > By day; Invoices > Excel | insights, tax | 2 |
| 15 | A package covers everything: no excluded items, limits, hours or child rate (AED 690 champagne went on it) | Room charges > Add package | segments | 2 |
| 16 | Staff cannot tell a child pass from an adult pass | Sell a child pass, open "Day passes without a sunbed" | segments | 2 |
| 17 | A gift card or pass code is shown once, with no copy, share or print | `/pos/gift-cards`, sell a card on a phone | guests, till | 3 |
| 18 | A new guest cannot be added from the counter, and the cup name is lost on the way | `/pos/counter`, Find guest, unknown number | till, guests | 3 |
| 19 | A free coffee is easy to miss: no stamps on the counter, reward far below the payment methods | Guest with 9 stamps, Take payment on a phone | till | 3 |
| 20 | The change to give disappears after looking at the receipt | Pay cash, Print receipt, Close | till | 3 |
| 21 | The incoming-call card covers half a phone, returns after Close, and leaves out the booking's allergy | Book from a call, close the card, reload | inbox | 3 |
| 22 | Raw help keys ("purchasing/bills.body") on 29 pages, English and Arabic | New company, `/stock/recipes` or `/purchasing/bills` | help | 3, 2 |
| 23 | The night's Excel leaves out promoter earnings, given away and walk-outs | Nights > a night > Profit > Excel | nightlife | 1 |
| 24 | Invoices, credit notes and receipts print the emirate as "DXB" (third audit in a row) | Any printed invoice | tax | 1, 2, 3 |
| 25 | "Opening float" stays English on the Arabic Z report | Arabic, open a shift's report | payments | 1 |
| 26 | A pass sale is recorded as "Gift card sold" | Sell a pass; Payments Excel, Journal | payments, ledger | 3 |

Fault 21's missing allergy is in the call card, which the booking-allergy change did not touch.

## Second round: two beach club days, and a café to its first VAT return

The lead asked for longer days. Played on `claude/audit` with `claude/stage-4` 73bc8a60 merged. The nightclub night was not played again.

**Gate** on `claude/audit` 6a52edf: lint, typecheck and build pass, `vitest` 2335 of 2335, `pnpm e2e` 199 of 199.

**Numbers:** sales, VAT, drawers, ledger, trial balance and profit agree to the fil over both beach days and over two quarters of the café; both filed VAT returns matched every invoice, bill and expense, and the closed period held. The exceptions are faults 27, 28 and 30.

Numbers continue from the first round. All reproduced by the day's reader; I confirmed in the code the causes of 27, 31 and 33.

| # | Fault | How to see it | Module | Told to |
| --- | --- | --- | --- | --- |
| 27 | Refunding yesterday's package meal adds that money to today's allowance: 838.02 billed to the hotel for a 600.00 package | Take a meal from the package, next day refund it, look the room up | segments | segments session |
| 28 | A drawer left open past closing time: neither day report adds up, and both say nothing is wrong | Open a second drawer, sell, leave it, sell and refund next day, print both day reports | payments | gift cards and passes session |
| 29 | Room charges show money given back as a plus, and the Excel has no date: adding the column bills 1,900.72 instead of 535.40 | Refund a package meal, Room charges > Excel | segments | segments session |
| 30 | A credit that corrects a wrongly priced supplier bill leaves stock cost unchanged, and the 05:30 job writes it back into the books (900.00) | Bill with a typing error, credit the difference with no goods returned, run past 05:30 | stock | stock session |
| 31 | The VAT page says boxes 3, 6, 7 and 10 are not recorded, while showing figures in 3 and 10 | Enter a reverse-charge bill, open the VAT return | tax | accounts and tax session |
| 32 | Nowhere to record that the VAT return was paid or refunded, short of a three-line manual journal entry | File a return | tax, ledger | accounts and tax session |
| 33 | A bill entered after its date books its goods today, so that month end asks for ever for a bill it has | Enter a bill dated last month with "add to stock" | purchasing, ledger | accounts and tax session |
| 34 | A bill ordered last night and settled this morning comes out of today's package | Leave a table bill open past closing, pay it from the package | segments | segments session (owner's rule to decide) |
| 35 | "Open shift" fills in the drawer somebody else has open, then refuses it | Leave a drawer open, open a shift as somebody else | payments | gift cards and passes session |

### Fixed by me in this round (test failed first)

- **Sales reports did not add up with cash rounding** (part of fault 14): a "Cash rounding" column. `apps/api/test/report-rounding.test.ts`. The invoices Excel part of fault 14 is still open.
- **The call card did not show the allergies of the caller's booking** (part of fault 21): it does now, to those who may see health information. Migration 2201; `inbox.test.ts` and the phone journey in `e2e/inbox.spec.ts`, English and Arabic.

Faults 1 to 26 that belong to a running session were sent to it. Faults 1, 4, 8, 9, 11 and 14 were seen again.

## What the earlier audits found, seen again

| Earlier fault | Now |
| --- | --- |
| Booking allergy reaches order and kitchen | fixed |
| Minimum-spend top-up stays; comp burns entry credit; free bill "being paid" | fixed |
| No ID prompt for alcohol | fixed on the paths played; guest-code accept seen on day 2 only |
| Gift card money not booked; pass cannot be used | fixed |
| Package refund sent to the room; refunded sunbed stays booked; refused charge sent again; Excel "Enter by hand" | fixed |
| Swapped milk not scaled; counter hides size and milk; receipt "Close" stuck | fixed |
| Discounts report blames the waiter | partly: names are right, "Approved by" empty, write-off not listed |
| Hotel statement and payment screen; emirate "DXB"; promoter pay not payable from the books | not fixed |

## Limits

- One run of each day, on one morning's clock. The nightclub ran on a shifted server clock to pass midnight.
- No real card terminal, printer, drawer, payment company, hotel system or phone system.
- No venue server or offline running this time. Arabic was looked at on the main screens, not every one.
- Setup was partly through the API; each record says where.


---

## Record of day 1

### Day 1: a full nightclub day (Neon Lounge, Dubai)

Stage-4 build in working copy w2, real server on :4020, Chromium. No product code changed. The server and browser clocks were shifted (preload script in day1/) so the night ran from Sat 2 Jan 2027 17:00 to Sun 3 Jan 03:30 Dubai, closing hour 5. Database timestamps (`created_at`) kept real time. Screenshots and Excel files are in scratch day1/shots.

#### What was played

| Step | How |
|---|---|
| Sign up (nightclub, lounge, shisha), TRN, alcohol and shisha licences | screen |
| Menu, recipes, ingredients, supplier, 9 tables, 4 staff | API |
| Opening stock: supplier bill AED 1,832 + VAT 91.60, received into stock | screen |
| Permits: trade, alcohol, entertainment, shisha, music | screen |
| Night settings (ID must be logged, 12 shisha seats, tokens 5, bottle package) | screen; the package set menu by API |
| Night (capacity 16, cover 100 / 50 drinks, fee 1,000, promotion 200), publish, promoter (20 a guest + 10%), guest list with cut-offs, VIP minimums (T1 3,000; T2 500 a head) | screen |
| Door, Arabic, phone: no-ID refusal, walk-ins, listed guests, refusal under age, out and back, full house, late guest with manager PIN | screen |
| Shift with float 500; door bills paid cash and card | screen |
| Bar tabs: card hold, ID check, entry credit, comp, comp over limit, drink tokens and reuse, bottle package, walk-out with PIN, write-off | screen |
| VIP: booking, deposit 1,000, arrive, order with ID check, shortfall charged, order more, top-up cancelled and charged again; T2 in Arabic | screen |
| Shisha (no-shift cash refused, card deposits, coal, one returned and one kept with PIN), cloakroom, kept bottle, "under 21" refusal on an order | screen |
| Lounge tables, cash with tip, partial refund with PIN | screen |
| Blind count and close, Z and day report, night profit, reports, invoices, credit note, receipt, VAT return, trial balance, balance sheet, profit, stock, promoter paid as an expense, Excel exports | screen |
| Guest QR menu in Arabic (look only) | screen |

#### Numbers

Every money total agreed. The only differences are 0.01 of rounding in stock.

| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| Inside after door play | 15 of 16 | door | 15 | yes |
| Let in | 19 | night profit | 19 | yes |
| Cover charges | 1,400 | night profit, invoices | 1,400.00 | yes |
| Sales incl. VAT (11 invoices 8,240 less credit note 25) | 8,215.00 | invoices page and Excel, sales report, payments Excel (without tips) | 8,215.00 | yes |
| VAT (per invoice 392.37 less 1.19) | 391.18 | VAT box 1b, sales report, account 2200 | 391.18 | yes |
| Net sales | 7,823.82 | home, profit, accounts, night, VAT | 7,823.82 | yes |
| VAT return Q1: output 391.18, input 91.60 | pay 299.58 | VAT screen, VAT Excel | 299.58 | yes |
| Drawer 500 + 1,190 + tip 10 - 25 | 1,675.00 | blind count, Z, day report, shift Excel | 1,675.00 | yes |
| Card net (6,150 - 100 returned) | 6,050.00 | day report, account 1200 | 6,050.00 | yes |
| Cash in safe (1,675 - 500 float - 405.71 promoter) | 769.29 | trial balance | 769.29 | yes |
| Walk-out: card 500, owed 1,000, written off | 1,000 bad debt | bar, account 6905, night | 1,000.00 | yes |
| VIP deposit 1,000 on table 1 | applied | pay screen, invoice B1-000007 | 1,000 + card 2,000 | yes |
| T2 top-up after ordering more | 775.00 | order, cancelled items | 775.00 | yes |
| Promoter Rami: 6 x 20 + 10% of 2,857.14 | 405.71 | night profit (English, Arabic) | 405.71 | yes |
| Night left: 7,823.82 - 1,000 - 200 - 405.71 | 6,218.11 | night screen and Excel | 6,218.11 | yes |
| Given away: 75 + 20 + 1,200 | 1,295.00 | night profit | 1,295.00 | yes (see fault 1) |
| Discounts incl. entry credit 100 | 1,395.00 | discounts, menu, staff reports, invoice B1-000009 | 1,395.00 | yes |
| Cost of goods | about 354.57 | profit, ledger 5000 | 354.58 | yes (rounding) |
| Stock value 1,832 - 354.58 | 1,477.42 | account 1400 / stock page | 1,477.42 / 1,477.43 | yes (0.01, trued up nightly by design) |
| Stock: vodka 5.6 L, rum 4.1 L, cola 41, water 44, lager 45, tobacco 1.98 kg | same | stock page | same | yes |
| Trial balance | balanced | accounts, Excel | 10,148.60 each side before the promoter expense | yes |
| Profit after promoter expense | 6,063.53 | profit page | 6,063.53 | yes |
| Drink credit on 9 paid covers sold without a wristband | 400 usable | nightlife.admission | 0 | **no (fault 2)** |

#### Faults, worst first

**1. A drink token makes a whole bottle free, outside the manager's money limit.**
- Harm: the AED 500 nightly give-away limit does not hold; each token can be worth a bottle.
- Steps: manager has used 75 of 500. Add "Vodka bottle" (1,200) to a bar tab. As manager, Comp it: refused ("more than you may give away", 425 left). As bar staff, "Use token" on the same line with a token the manager made.
- Happened: line 0.00; comp "used" stays 75; only the token count moves. Expected: a token covers one serve only (or a set list / price cap), or counts against the money limit.
- "Use token" is also offered on the AED 1,500 bottle package line (button seen, not pressed).
- Files: apps/api/src/modules/nightlife/application/comps.ts `redeemToken` (any line of type drink or alcohol). Module: nightlife.

**2. Entry "of which for drinks" is lost when the guest is let in without a wristband number.**
- Harm: the guest pays for drink credit that can never be used; nobody is told.
- Steps: night with cover 100, drinks 50. On /pos/door let in walk-ins (or a listed guest who pays cover) leaving "Wristband number" empty; take payment.
- Happened: admitted and billed; `credit_fils` is 0 (7 people paid 700, listed guest paid 100: 400 of credit gone). Credit can only be spent by typing a wristband number. Expected: the door asks for a wristband when the cover carries credit, or holds the credit another way.
- Files: nightlife/application/door.ts (`credit = ... wristband && ... : 0`), apps/web/src/pages/pos/door. Module: nightlife.

**3. After midnight the day report and payments page show the new calendar day: empty.**
- Harm: the manager closing the night at 03:30 sees "Nothing yet" and "No payments in these days" while AED 8,215 was taken that business day.
- Steps: with sales on business day 2 Jan, at 03:30 on 3 Jan open Money > Shifts and drawers > "Day report"; open Money > Payments.
- Happened: "Day report · 3 Jan 2027, Nothing yet"; payments empty. Setting "To" to 2 Jan gives the right figures. Expected: both open on the business day, as home and the sales report do. Money > Expenses "Add expense" also dates 3 Jan.
- Files: apps/web/src/pages/console/money-shifts/page.tsx (`localDate(new Date())`), money-payments/page.tsx, features/ledger/common.tsx `todayDate`. Module: payments (ledger for the expense date).

**4. Tax invoice, credit note and receipt print the emirate as "DXB".** (audit-2, not fixed)
- Harm: a code on a legal document.
- Steps: open any /print/invoice/:id. Happened: "Marina, Dubai Marina Walk, DXB". Expected: "Dubai / دبي".
- Module: tax.

**5. The night's Excel leaves out what promoter pay is worked from.**
- Harm: the promoter table (guests, table spend, earned), "Given away" and "Walk-outs unpaid" are on screen but not in the file.
- Steps: Nights > night > Profit > Excel. Happened: six rows of totals only.
- Files: apps/web/src/pages/console/night-detail. Module: nightlife.

**6. Arabic Z and day reports print "Opening float" in English.**
- Steps: Arabic, Money > Shifts > open a shift. Happened: "رصيد البداية · Carla · Opening float".
- Module: payments.

#### Re-checked (audit-2, day 2 and related)

| Earlier fault | Now |
|---|---|
| 1. Shortfall top-up stays after more is ordered; cannot be charged again once cancelled | **Fixed** (1,975 fell to 775; cancelled and charged again; now asks to confirm) |
| 2. Comp on a bill with entry credit under-records and burns credit | **Fixed** (comp recorded 75, credit re-spread over other drinks) |
| 3. No age/ID prompt for alcohol | **Fixed** on bar tab, package and order screen; "Under 21" refuses the item. Guest-QR accept not re-run |
| 4. Discounts report blames the waiter | **Partly**: "Mansour, Wael" named; one row per bill; "Approved by" empty; write-off no longer listed there |
| 5. Guest menu shows Entry / top-up at 0.00 | **Fixed** |
| 6. Free bill says "being paid right now" | **Fixed** ("Close, nothing to pay") |
| Deposit not tied to VIP booking; shisha not tied to a bill | **Fixed** |
| Supplier prices and modifiers in Arabic on invoice (D3) | Modifier names print in both languages here |
| Promoter commission and performer fee not payable from the books | **Unchanged**: paid by hand as an expense |

#### Seen, not counted as faults

- Z and day report list "Deposit" (already-taken money applied) and "House account" (a debt) under "Money taken", so adding the lines overstates money; no total line is shown.
- Cash moved to the safe in the close dialog does not appear on the Z report ("Moved to the safe 0.00"); the books have it.
- A person counted "Out" without a wristband number cannot come "Back" with it ("already inside").
- Waiters see "Entry", "Deposit kept" and "Minimum spend top-up" as any-price items on the order screen.
- One cloakroom ticket was left uncollected on purpose; the night stays "Published" with 15 inside, as there is no "close the night" step.
- Bar drinks never marked ready show as "12 kitchen tickets are late" on home (no bar screen was run).

#### Not played, and why

- Real card terminal, card hold through a payment company, printers: none available.
- Venue server and offline running; Sharjah, Ras Al Khaimah; advance ticket sales; month or quarter end.
- Marking the VAT return filed, and closing the books.
- Bar, till, shisha and cloakroom screens were played in English; door, VIP T2, night profit, Z, reports, invoices and guest menu were seen in Arabic.


---

## Record of day 2

### Day 2: a hotel beach club in Dubai with all-inclusive guests (stage-4 audit copy w3, 2 Jan 2027, 11:10 to 11:50 Dubai)

Company "Marsa Bay Beach Club": hotel outlet + beach club, licensed, service 10% (waiter, counter, table code, website), municipality fee 7%, fee on service, VAT on fee, "VAT included, charges added". So a guest pays menu price x 1.177. Real server on :4030, Chromium. Scripts and screenshots in a3/day2/.

Note on my setup: the server was restarted once with `MF_PUBLIC_URL=http://localhost:4030`, because the practice payment page otherwise points at the dev port. Not a product fault.

#### What was played

| Step | How |
|---|---|
| Sign-up, company TRN, 4 staff, menu (13 items), ingredients, recipes, opening stock by supplier bill, floor (8 sunbeds with codes, 6 tables), 9 of the 10 sunbed-map spots, practice payment company | API |
| Charges page, hotel system "Practice", package "All inclusive" AED 300 a person (code BB), one sunbed on the map, online booking switched on with day and child passes | screen |
| Online, phone, Arabic: sunbed, 2 day passes, 1 child pass (paid on the practice page); a fourth booking left unpaid | screen |
| Till (cashier): open shift, cabana cash, sunbed card, 2 adult passes and 1 child pass cash, counter sales (card with tip, cash) | screen |
| Orders by sunbed code on a guest's phone (Arabic and English), kitchen (Arabic), waiter on a phone (English; Arabic looked at), ID prompt for wine and champagne | screen |
| Room 104: package in two goes, then extras card 400 and cash; room 101 with a child's meal; rooms 110, 105 (room charge), 130 (hotel refuses) | screen (orders for 105, 110, 130 by API) |
| Refunds: package-covered juice; paid dish in cash; refused room charge; card sunbed then cancel and re-sell | screen |
| Second drawer (pool bar, manager); both drawers counted blind and closed | screen |
| Room charges page and Excel, customer accounts, hotel's payment by manual journal entry, Z report, day report, invoices, payments, reports, VAT return (EN, AR), fee statement, trial balance, stock, home, profit | screen; ledger read also by API |

#### Numbers

Expected figures worked out separately (day2/calc.py: per invoice, net = menu/1.05, service 10%, fee 7% of both, VAT 5% of all three, each rounded to the fil).

| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| 16 tax invoices, before cash rounding | 4,392.58 | invoices | 4,392.58 (with -0.05 rounding: 4,392.53) | yes |
| 4 credit notes (sunbed 176.56, 2 hammour 341.33, 2 juice 75.33, 2 cola 42.38) | 635.60 | refunds report, prints | 635.60 | yes |
| Sales after refunds | 3,756.93 | invoices, sales report, payments | 3,756.93 (payments 3,766.93 with tip 10) | yes |
| Net / service / fee / VAT | 3,040.01 / 304.00 / 234.07 / 178.90 | sales report, ledger, fee statement | same | yes |
| Sales report row, columns added up | 3,756.93 | report "By day" | columns add to 3,756.98 | **no (fault 10)** |
| VAT return Q1 box 1b | 3,578.08 / 178.90 | VAT return, account 2200 | same | yes |
| Box 9 / net VAT | 2,610.00 / 130.50; 48.40 | VAT return, account 1500 | same | yes |
| Trial balance | balanced | screen, Excel | 6,507.51 = 6,507.51 | yes |
| Profit | 3,344.01 - 238.20 + 0.03 = 3,105.84 | profit page, home, accounts | 3,105.84 | yes |
| Cost of food and drink | 238.20 | ledger, profit | 238.20 | yes |
| Stock value | 2,610.00 - 238.20 = 2,371.80 | stock page, account 1400 | 2,371.80 | yes |
| Till 1 drawer | 500 + 1,608.25 - 341.33 = 1,766.92 | Z report | 1,766.92; coins make it 1,767.00 | **0.08 over (fault 5)** |
| Pool bar drawer | 200 + 176.50 = 376.50 | close, Z | 376.50, exact | yes |
| Moved to safe at closing, Till 1 | 1,267.00 | Z report | 0.00 (ledger has 1,267.00) | **no (fault 9)** |
| Card / online on the way | 466.49 / 765.05 | accounts 1200, 1210 | same | yes |
| Package used (after juice refund) | 235.41 + 364.59 + 138.88 + 310.73 - 75.33 = 974.28 | payment report "Account customer" | 974.28 | yes |
| Room 104 allowance left | 600 - 600 + 75.33 = 75.33 | room lookup | 75.33 | yes |
| Hotel owes (package + room charge 117.69) | 1,091.97 | room page, account 1230 | 1,091.97 both | yes |
| Hotel owes, customer accounts page | 1,091.97 | Money > Customer accounts | 0.00 | **no (fault 3)** |
| After recording the hotel's payment | bank 1,091.97, 1230 zero | ledger | same | yes |
| Online page price against charge, one sunbed | 150.00 shown | payment page | 176.56 charged | **no notice (fault 2)** |

#### Faults, worst first

**1. A bill can be paid from a room's package with no manager approval.**
Harm: every other pay-later method needs a manager's PIN, and the pay screen says so. Taking from the package asks nothing and shows no signature prompt of its own, so the hotel can be billed for something its guest never had, and the control over cash that should have been taken is weak.
See it: sign in as cashier, open any unpaid bill, Charge to a room, type a room with a package, "Take ... from the package". Done on 4 bills (rooms 104 twice, 101, 110). "Charge ... to room" on the same screen asks for the PIN.
Happened: paid at once. Expected: the same approval (or at least one the owner can set).
Files: apps/api/src/modules/segments/application/hotel.ts `chargePackage` (no `ctx.allow`, unlike `chargeRoom`). Module: segments.

**2. Online beach booking shows prices without the service charge and fee, and nothing says they are added.**
Harm: guest is shown 150 and charged 176.56; 200 shown, 235.40 a pass. The table menu does say "10% service charge is added ..."; this page does not. Likely a consumer-law complaint.
See it: Charges "VAT included, charges added", switch online booking on, open /beach-book/<branch>, choose a sunbed, Pay. The payment page shows only a total.
Expected: the total to be paid, or the same sentence, before "Pay and book".
Files: apps/web/src/pages/guest/beach-book/page.tsx, segments/application/beach-online.ts `onlineBeach`. Module: segments.

**3. The hotel's account does not exist: no statement and nowhere to record its payment.**
Harm: the hotel owes 1,091.97 and Money > Customer accounts ("Companies and hotels that eat now and pay later. You see what each one owes") shows nothing. I added "Marsa Bay Hotel": it stays at 0.00. The room page gives one day at a time and mixes package billing with charges to rooms. The only way found to record the money is a manual journal entry (Bank / 1230), which an owner or cashier would not know; no month statement can be printed to send the hotel. "Add an older invoice" would not help (it makes a second debt; read, not run).
See it: pay one bill from a package, open Customer accounts.
Files: segments/application/hotel.ts (`house_account` with no account), ledger/application/house-accounts.ts. Module: segments with ledger. Audit 2 noted this; still there.

**4. An all-inclusive package covers everything; nothing can be left out or limited, and there is no child rate.**
Harm: room 104's package paid 364.59 of a bill with an AED 690 champagne bottle; it would equally pay a sunbed, a cabana or a day pass. The form has only code, names, AED per person a day, in use. No excluded items or sections, no per-item limit (e.g. drinks), no hours. A child counts as whatever the hotel system says "persons" is, at the adult amount.
See it: Room charges > Add package; then take a champagne bill from it.
Files: segments/domain/hotel.ts `packageUse`, contracts/segments/hotel.ts, pages/console/hotel/page.tsx. Module: segments. (A gap rather than a broken rule.)

**5. A cash refund is not rounded to the coin, so the drawer cannot balance.**
Harm: the till rounds cash sales to 25 fils but asks the cashier to "Hand the guest AED 341.33 in cash". No such coins: the honest drawer is 0.08 over, and the shift close demands a reason. Every unrounded refund does this.
See it: pay a bill partly in cash, refund 2 x hammour (145) with these charges, close the drawer.
Expected: 341.25 asked and booked, with the 0.08 as rounding, as on a sale.
Files: payments/application/refunds.ts (no `roundToCoin`; pay.ts has it). Module: payments.

**6. A guest can order a sunbed or cabana from a sunbed's table code: charged, not booked.**
Harm: the menu shows "Sunbed", "Cabana", "Day pass" (0 kcal) with the food. The order goes "to the kitchen", is billed 588.50, and the map still shows the cabana free, so it can be sold twice. They have to be on the live menu for the map to sell them.
See it: open a sunbed's code /t/<code>, add Cabana, Send; open Sunbeds and day passes. (I cancelled the order afterwards as manager.)
Expected: pass items not offered by table code, or the order books the spot.
Files: ordering/application/guest/menu.ts, segments/application/beach.ts. Module: ordering / segments.

**7. Staff cannot tell a child pass from an adult pass.**
Harm: at the gate two adults can come in on child passes. The map's list and the booking window show only name and number of people; the online confirmation for the child pass reads "Day pass" (تذكرة يوم).
See it: sell a child pass, open it under "Day passes without a sunbed".
Files: pages/console/beach/page.tsx `Booking`, pages/guest/beach-book/page.tsx (`t('online.pass')` for every pass), contracts SpotBooking (no item name). Module: segments.

**8. The guest's bill does not add up, and the till shows no charges at all.**
Harm: disputes. Phone: 136.00 + 64.00 + service 19.05 + fee 14.67 = 233.72, total 235.41 ("VAT in the total 11.21"); the 1.69 VAT on the charges has no line. Cabana: 500 + 47.62 + 36.67 = 584.34 against 588.50. Till bill window and pay screen: items 200.00, total 235.41, nothing between. The printed tax invoice is right.
See it: the settings above, order from a table code; open the bill at the till.
Files: pages/guest/order/bill.tsx, features/ordering/bill-dialog.tsx, pages/pos/pay. Module: ordering / payments.

**9. The Z report and day report leave out cash moved to the safe at closing, and the difference.**
Harm: the paper says "Moved to the safe AED 0.00" although 1,267.00 (and 176.50 on the other drawer) left at closing; the ledger has both. There is also no difference line or reason on the report (they are only on the list).
See it: close a shift with an amount in "Move to the safe", open its Z report.
Files: payments/application/reports.ts / shift.ts. Module: payments.

**10. Money columns do not add up on the sales report and the invoices Excel.**
Harm: an accountant cannot tie them out. Sales "By day": 3,040.01 + 304.00 + 234.07 + 178.90 = 3,756.98, Total 3,756.93 (no rounding column). Invoices Excel has Before tax, VAT, Total only: B1-000009 933.33 + 54.93 against 1,153.34 (service and fee missing).
Files: insights/application/reports.ts; pages/console/invoices. Module: insights / tax.

**11. The Stock page shows raw text keys as its help.**
"stock.body" and "First step: stock.first", English and Arabic (day2/shots/stock-help-en.png).
Files: apps/web/src/shared/i18n/locales/help/{en,ar}.json (no `stock.*`). Module: stock.

Seen, smaller or for the lead:
- The sunbed map and the floor's sunbeds (the ones with QR codes) are two unrelated lists with the same names. The waiter's floor shows S2 "Free" while it is booked; an order by sunbed code knows neither the booking nor the room, so staff must ask which room.
- An unpaid online booking stands on the waiter's floor under "Without a table" as "Seated, waiting for payment".
- A room charge the hotel refuses leaves the bill "paid"; the way out found was to refund and sell again.
- The owner cannot see which passes are offered online, only "Remove all day passes (2)".
- Sunbeds and passes carry service charge and municipality fee like food (also raised in audit 2; ask a tax agent).
- Invoice prints the emirate as "DXB".

Worked: ID prompt when a waiter adds champagne and when accepting a guest's wine; a used allowance stops; package refund goes back to the hotel's account and the allowance, not the room; refused charge is "Not accepted"; refunded sunbed can be cancelled and re-sold; VAT, ledger, fee statement, stock and profit agree to the fil; Arabic VAT return, fee statement, room page and beach map read well.

#### Re-checked (audit 2)

| Audit 2 fault | Now |
|---|---|
| Day 4 #2: package refund sent to the guest's room | **fixed** ("Billed to the hotel", not sent) |
| Day 4 #7: refunded sunbed stays booked | **fixed** |
| Day 4 #8: Excel says "Enter by hand" for package meals | **fixed** |
| Day 4 #9: refused then refunded charge offered for sending | **fixed** ("Given back, not sent") |
| Day 2 #3: no age or ID prompt for alcohol | **fixed** on the two paths played |
| Day 4 gap: no hotel statement or payment screen | not fixed (fault 3) |
| Day 4 gap: package covers any item | unchanged (fault 4) |
| Day 5 #6: emirate printed as "DXB" | not fixed |

#### Not played, and why
- A real hotel system, card terminal, payment company, printer or drawer: none here. "Paper" means the print pages and on-screen reports.
- Wine or champagne ordered under age and refused; split by seat; Tabs; discounts and comps: outside the day.
- A second day or midnight (allowance reset), month end, filing the VAT return: one morning's clock.
- Paired devices and PIN sign-in, a venue server offline, e-invoicing.
- The cashier's till screens were played in English only.


---

## Record of day 3

### Day 3: a small café run by one person on one phone

Commit: 4fdec734 (stage-4 4199c6a4 plus the booking-allergy change). Copy w4, port 4040, real server, Chromium at 390x844 with touch, 2 January 2027 about 11:10 to 11:30 Dubai. Company "One Cup Cafe" (Dubai, TRN). No product code changed. Scripts and screenshots are in `a3/day3/`.

**Verdict:** the money adds up. One person can do the whole day on one phone, but does not hear of table orders unless looking at the right screen, cannot pass a gift card code to the buyer properly, and meets untranslated text on many pages.

#### What was played

All steps on the phone screens unless said. The API was not used for any business step.

| Step | Notes |
|---|---|
| Sign-up, setup guide (business, hours, VAT, 4 tables, one kitchen screen, sample menu, publish, go live) | Practise, team, printers skipped |
| Supplier, 5 ingredients, supplier bill of 875.70 with "add to stock" | |
| Recipes: flat white (with Large = 150% and an oat swap), croissant | |
| Stamp card (9 stamps), gift card 100, pass of 5 flat whites for 100, both paid in cash | |
| Shift with float 200 | |
| Counter: Large oat flat white + croissant (cash, change), 8 flat whites (card), free coffee, gift card, pass, 4 flat whites (cash, change) | Guest added under Guests, then attached |
| Phone call typed in, booking with peanut allergy, arrived, seated, order from the table | |
| Two table-code orders from guests' own phones while the counter screen was open, "bill, paying cash", cash at the table, card, cash + card split | Guest phones are separate browser contexts |
| Two refunds (cash, back to gift card), pay-out 25, expense, X report, blind count, close | |
| Reports, invoices, payments, shifts, day report, VAT return, trial balance, balance sheet, journal, profit, stock, Excel files, A4 invoice, credit note | |
| Arabic: tables, counter, till, shift, bookings, gift cards, home, profit, VAT, stock, recipes, bills, suppliers, loyalty, accounts, setup, menu, reports, dish choices, guest table page | Viewed, no Arabic sale |

#### Numbers

Invoices: 45.00, 176.00, 0.00 (free), 36.00, 20.00 (pass), 32.00, 26.00, 36.00, 88.00 = 459.00. Credit notes: 14.00 + 14.00 = 28.00.

| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| Large oat flat white | 22 + 4 + 5 = 31.00 | counter, receipt | 31.00 | yes |
| VAT in 45.00 / net | 2.14 / 42.86 | receipt, A4 | same | yes |
| Unit price x quantity on the A4 line | 31.00 | A4 invoice | 22.00 x 1, amount 31.00 | **no (fault 4)** |
| Sales after refunds | 431.00 | invoices, sales report | 431.00 | yes |
| Net / VAT | 410.50 / 20.50 | home, report, VAT box 1b, accounts 4000+4010 and 2200, VAT Excel | same | yes |
| Invoice Excel: before tax, VAT, total | 437.16, 21.84, 459.00, refunded 28.00 | Excel | same | yes |
| Money in, net | 459 - 28 + 200 = 631.00 | payments screen and Excel | 631.00 | yes |
| Cash / card / gift / pass | 385 / 218 / 36 / 20 | X, Z, day report, account 1200 | same | yes |
| Drawer | 200 + 385 - 14 - 25 = 546.00 | X, count, Z, shifts Excel | 546.00, exact | yes |
| Cash in safe after close | -200 float + 346 = 146.00 | account 1020 | 146.00 | yes |
| Left in drawer | 200.00 | account 1010, next shift | 200.00 | yes |
| Gift cards and passes owed | 64 + 80 + 14 = 158.00 | loyalty, account 2310 | 158.00 | yes |
| Stamps owed | 2.36 x 2/9 = 0.52 | loyalty | 0.52 in loyalty, not in the accounts | noted |
| Supplier bill / input VAT | 875.70 / 41.70 | bills, account 2000, 1500, VAT box 9 | same | yes |
| VAT return Q1 | 20.50 - 41.70 = -21.20 | VAT page | -21.20 | yes |
| Stock used | beans 315 g, milk 2.4 L, oat 225 ml, cups 17, croissants 3 | stock page | same | yes |
| Cost of goods | 58.23 | accounts 5000, journal, profit | 58.23 | yes |
| Stock value | 834 - 58.23 = 775.77 | account 1400; stock page | 775.77; page 775.78 | 1 fil (rounding) |
| Profit before / after the expense | 352.27 / 327.27 | home, profit, balance sheet | same | yes (see friction 5) |
| Trial balance | balanced | screen, Excel | 1,464.70 = 1,464.70 | yes |

#### Faults, worst first (all reproduced)

**1. A guest's table order gives no sign on the counter, till or tables screens.**
Harm: one person serving never learns of the order; only the kitchen screen sounds.
Steps: guest ordering as set up by default ("guests order at once"); keep the phone on `/pos/counter`; order from a table code on another phone; wait.
Happened: no bell, badge or sound. A bell (with sound) appeared only when the guest then tapped "Bill, paying cash". Expected: the same bell and sound for a new table order. The POS header also has no notifications bell.
Files: `apps/web/src/features/ordering/call-bell.tsx` (counts only calls and orders waiting to be accepted). Module: ordering / till.

**2. 29 pages show untranslated help text, such as "purchasing/bills.body" and "First step: purchasing/bills.first".**
Harm: every new user sees code words at the top of Stock, Recipes, Purchasing, Team and Licences pages, in English and Arabic.
Steps: new company, open `/stock/recipes` or `/purchasing/bills` (or tap "?").
Cause: the help texts and their test cover only one folder level (`pages/{console,pos}/*/route.ts`); nested pages have none.
Files: `apps/web/src/features/help/texts.test.ts`, `shared/i18n/locales/help/{en,ar}.json`, `features/help/page-help.tsx`. Module: help.

**3. Eggs and peanuts show as "allergen.eggs" and "allergen.peanuts" in stock and recipes.**
Harm: two serious allergens are unreadable where the owner records them.
Steps: `/stock`, Add ingredient, Allergens (EN and AR); or open the croissant recipe after adding an egg ingredient ("Contains: allergen.eggs").
Cause: `stock/en.json` has `allergen.egg` and `allergen.peanut`; the code asks for `eggs` and `peanuts`.
Files: `apps/web/src/shared/i18n/locales/stock/{en,ar}.json`. Module: stock.

**4. The A4 tax invoice prints a unit price that does not give the line amount.**
Harm: a legal document reads 1 x 22.00 = 31.00; the price of Large and Oat milk appears nowhere.
Steps: sell Flat white Large, Oat milk; Money, Invoices, the invoice, "Print on A4".
Files: `apps/web/src/features/tax/receipt.tsx` (`line.unitPriceFils`). Module: tax.

**5. A gift card or pass code is shown once and cannot be copied, shared or printed.**
Harm: the screen says "Write it down or photograph it", which one phone cannot do to itself; a wrong letter or a stray tap on X loses the buyer's money until it is given back.
Steps: `/pos/gift-cards`, sell a card. Only "Done" and "Close". The same for the new card made by a refund to a gift card ("New card code, shown only now"), so the guest then holds two cards.
Module: guests / till.

**6. A new guest cannot be added from the counter.**
Harm: no stamp card for a first-time customer without leaving the sale; the cup name typed is lost on the way.
Steps: `/pos/counter`, add items, type a cup name, Find guest, a new number: "Nobody found." and nothing else. Go to `/guests`, add, come back: basket kept, cup name empty.
Module: till / guests.

**7. A free coffee is easy to miss.**
Harm: the guest's reward is not given. The counter shows only the guest's name (no stamps); on the payment page "Coffee card" sits under all payment methods, about 1,285 px down on an 844 px screen, with "Points: 0" above it although points are off.
Steps: guest with 9 stamps, one flat white, Take payment.
(The old dead screen after "Free coffee" is fixed.) Module: till / payments.

**8. The change to give disappears after looking at the receipt.**
Steps: pay 45.00 with 50.00, "Print receipt", "Close". "Change AED 5.00" is gone, only "Paid AED 45.00".
Module: till.

**9. The incoming-call card covers the booking list and half the phone, comes back after being closed, and leaves out the allergy.**
Steps: `/host`, Incoming call, Book a table with peanuts. The card lies over the "Arrived" button. Close it, reload any screen within 3 minutes: it is back, over tables, counter or settings. It showed "Arrived" after the party was seated, and no allergy though the booking has one.
Files: `apps/web/src/widgets/incoming-call/index.tsx`. Module: inbox.

**10. A pass sold is recorded as "Gift card sold".**
Steps: sell a prepaid pass; Money, Payments, Excel; Accounts, Journal. Both sales read "Gift card sold".
Module: payments / ledger.

#### One person on one phone: where it is slow, stuck or out of reach

No dead end stopped the day. In order of weight:

1. Table orders and paid counter sales: fault 1. Every paid counter drink also waits on the kitchen screen to be tapped off (Start, then each line). After the shift was closed 9 tickets were still open, some 11 minutes old.
2. Bookings are not linked from the till or tables header. From the till: Back office, menu, Guests, scroll, Reservations (5 taps).
3. A "bill, paying cash" call stays after the bill is paid until "Done"; each table then needs "Cleared". Two extra taps a table.
4. Payment page is long: cash sits about one screen down, card and gift card below that, reward below that. The counter shows about four dishes once something is in the basket.
5. A pay-out is not an expense until entered again under Money, Expenses ("Paid from: Cash from the till"). Until then home and profit overstate by 25.00 and the money sits in "Cash taken from tills, to be explained". Nothing at closing asks about it.
6. With no printer, nothing can be sent from the phone: receipt, credit note, X and Z report, gift code. The refund result offers no credit note to show; it is under Money, Invoices.
7. Changing size or milk is: tap the dish (adds the default), tap the basket line, choose, Save.
8. Buying stock: supplier and each ingredient must be made first, on other pages; none can be added from the bill. After saving an ingredient its detail panel opens and must be closed before the next.
9. The kitchen step of the guide offers one screen or two, and no plain "I make it myself" (only "Leave for later").
10. On booking times, hours already past look the same as full ones (struck through; read out as "full").

#### Smaller

- Tax invoice and receipt print the emirate as "DXB" (audit-2, still there).
- "1 bookings". Allergy chips in the booking dialog are lower case ("gluten").
- X and Z reports count gift card and pass sales under "Cash sales" and do not show the cash moved to the safe at close.
- Stamp value is shown as owed on the loyalty page but is not in the accounts (0.52). Not checked whether that is intended.

#### Re-checked (audit-2 items on this day's path)

| Item | Now |
|---|---|
| Booking allergy reaches the order and kitchen | **fixed** ("Allergy at this table: peanuts", kitchen asks "I saw the allergy, start") |
| Prepaid pass cannot be used | **fixed** |
| Gift card and pass money not in drawer or books | **fixed** |
| Free coffee dead screen | **fixed** |
| Counter basket hides size and milk | **fixed** |
| Swapped milk does not grow with size | **fixed** (Large oat used 225 ml) |
| "Print receipt", "Close" stuck | **fixed** |
| Modifiers English only on receipt | **fixed** |
| No cup name at the counter | **fixed** |
| Sample menu without sizes or milk | **fixed** |
| Emirate printed as "DXB" | not fixed |
| Refund below zero stamps; "Run out" message; PIN sign-in landing page; practice ticket | not re-run |

#### Not played, and why

- Real printer, card terminal, phone system, SMS: none exists here. Card answers were pressed by hand; the call was typed in.
- Offline / venue server, online payment from the table, PIN sign-in on a paired phone (the owner stayed signed in).
- A day report across midnight, filing the VAT return (the quarter has not ended).
- Whether the phone keyboard covers the bottom sheets (Find guest, Pay out): no on-screen keyboard in this browser.


---

## Second round, record of day 2

### Day 2: two consecutive days at an all-inclusive hotel beach club (Dubai)

Copy w2, stage-4 audit build, real server on :4020, Chromium. No product code changed. Server and browser clocks shifted with day2/clock.cjs: Sat 2 Jan 2027 10:00 to Sun 3 Jan 22:00 Dubai, closing hour 3. Database `created_at` kept real time. Charges: service 10%, fee 7%, VAT on fee, "VAT included, charges added" (guest pays menu x 1.177). Package BB AED 300 a person a day; practice hotel system and practice payments. Scripts, screenshots and Excel files in a4/day2/.

#### What was played

| Step | How |
|---|---|
| Sign-up, staff, menu, ingredients, recipes, opening stock bill, floor | API |
| Charges, hotel system, package, practice gateway's use, one sunbed, online booking and passes | screen (gateway and the other 9 spots by API) |
| Day 1: online bookings for tomorrow (paid, unpaid, one unpaid across midnight, one paid after midnight), counter sunbed today and tomorrow, cabana for tomorrow left unpaid | screen |
| Day 1: room 104 (2 persons, two nights) and 101 package, room 105 charge with manager PIN, cash, table order for 104 left open overnight (waiter on a phone), second drawer "Pool bar" left open overnight, package meal at 00:20 | screen |
| Till 1 counted and closed after midnight; day report, Z | screen |
| Day 2: allowance reset, open bill and unpaid cabana settled, guests marked arrived, paid booking refunded and cancelled, refunds of day-1 package, room and cash sales, over-allowance meal, both drawers closed | screen |
| Room charges (two days, Excel), reports by day and for the two days, invoices, payments, VAT return, trial balance, profit, stock, home, hotel payment by manual journal entry | screen |
| Arabic: room charges, day report (looked at) | screen |

#### Numbers

Expected worked out in day2/calc.py (per invoice: net = menu/1.05, service 10%, fee 7% of both, VAT 5% of all three).

| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| 11 invoices of 2 Jan (with cash rounding) | 2,409.34 | invoices, sales report | 2,409.34 | yes |
| 6 invoices of 3 Jan less 4 credit notes | 929.90 | sales report | 929.90 | yes |
| Both days | 3,339.24 | sales report, invoices, payments | same | yes |
| Net / service / fee / VAT, both days | 2,701.91 / 270.21 / 208.05 / 159.02 | sales report, trial balance | same | yes |
| VAT return Q1 box 1b / output | 3,180.17 / 159.02 | VAT screen, VAT Excel, account 2200 | same | yes |
| Box 9 / net VAT | 2,610.00 / 130.50; 28.52 | VAT screen | same | yes |
| Trial balance | balanced | screen, Excel | 6,181.99 = 6,181.99 | yes |
| Profit | 2,972.12 - 236.00 + 0.05 = 2,736.17 | accounts, profit | 2,736.17 | yes |
| Cost of food / stock value | 236.00 / 2,374.00 | accounts, stock, account 1400 | same | yes |
| Card / online on the way | 588.50 / 823.92 | accounts 1200, 1210 | same | yes |
| Till 1, 2 Jan | 500 + 433.00 = 933.00 | count, Z | 933.00 | yes |
| Pool bar (open across both days) | 200 + 42.50 + 21.25 - 80 = 183.75 | count, Z | 183.75 | yes |
| Till 1, 3 Jan | 500 + 41.25 - 176.50 = 364.75 | count | 364.75 | yes |
| Cash in tills / safe | 383.75 / -102.25 | trial balance | same | yes |
| Hotel owes, 2 Jan / 3 Jan | 1,109.92 / 535.40 | Room charges page | same | yes (but see faults 1, 3) |
| Hotel owes, two days | 1,645.32 | account 1230 | 1,645.32; 0.00 after the journal entry | yes |
| Room 104 allowance, 3 Jan before anything | 600.00 | room screen | 600.00 | yes |
| Room 104 allowance after refunding a 2 Jan meal | 600.00 - 155.36 = 444.64 | room screen | **785.97** | **no (fault 1)** |
| Day report 2 Jan, drawer | 700 + 475.50 - 0 = 1,175.50 | day report | **1,116.75** | **no (fault 2)** |
| Day report 3 Jan, drawer | 500 + 62.50 - 256.50 = 306.00 | day report | **364.75** | **no (fault 2)** |
| Online booking unpaid | freed after 35 minutes, late payment refused | map, payment page | freed; page offers only "Go back" | yes |

#### Faults, worst first

**1. Refunding yesterday's package meal gives the room that money again on top of today's allowance.**
- Harm: the guest can eat far over the package and the hotel is billed for it. Room 104 (2 x 300) had 838.02 taken from its package on 3 Jan.
- Steps: 2 Jan 00:20, cashier takes 341.33 from room 104's package. 3 Jan, pay a 155.36 bill from the package. Manager: /pos/refund/<the 2 Jan invoice> > Everything > Give back. Open any new bill > Charge to a room > 104 > Find.
- Happened: "All inclusive: AED 785.97 left today"; a 682.66 meal was then taken from the package without a word. Expected: 444.64 left; a refund of an earlier day does not raise today's allowance.
- Cause: the reversal is dated the day of the refund and `usedToday` subtracts it from that day.
- Files: apps/api/src/modules/segments/application/hotel.ts `addPosting`, `usedToday`, `onRefund`. Module: segments.

**2. With a drawer open across the closing hour, neither day report adds up, and both say nothing is wrong.**
- Harm: cash looks 58.75 missing on one day and 58.75 extra on the other; the owner cannot reconcile either day. Before that drawer is closed the day report also shows "Should be 1,175.50, Counted 933.00" (a seeming 242.50 shortage) with no word that a drawer is still open.
- Steps: manager opens drawer "Pool bar" (200) on 2 Jan, sells 42.50 cash, leaves it open. Next day sells 21.25 and refunds 80.00 in cash from it, closes it. Money > Shifts > set To > Day report, for each date.
- Happened: 3 Jan: started 500.00, sales 62.50, given back 256.50, "Should be in the drawer 364.75" (the lines give 306.00). 2 Jan: 700.00 + 475.50, "Should be 1,116.75" (lines give 1,175.50). The Pool bar shift is listed under 2 Jan only; nothing warned anyone that it was still open the next day.
- Expected: the drawer lines and the total cover the same money; an open drawer is named.
- Files: apps/api/src/modules/payments/application/reports.ts `figures`, `dayReport` (sales by payment day, float/expected/counted by the day the shift opened). Module: payments.

**3. The hotel cannot be sent the room charges: money given back shows as a plus, and the Excel has no date.**
- Harm: whoever adds up the column bills the hotel 1,900.72 for 3 Jan instead of 535.40; two days' files cannot be told apart.
- Steps: after a refund of a package meal or room charge, open Room charges for that day > Excel.
- Happened: rows "Given back 341.33" (positive), on screen, print page and Excel, English and Arabic; Excel columns are Room, Guest's name, Type, Amount, Status only (no date, time or invoice number). The "Total for the day" does subtract them. Expected: a minus sign, and date and invoice number in the file.
- Files: apps/web/src/pages/console/hotel/page.tsx (`Postings`, export columns). Module: segments.

**4. A bill ordered last night and settled this morning is taken from today's package.**
- Harm: yesterday's cap is bypassed (room 104 had 23.26 left on 2 Jan) and the guest starts today with 155.36 less; the hotel statement puts the dinner on the wrong day.
- Steps: 2 Jan 20:00, table order 155.36, leave it unpaid past 3:00. 3 Jan: Charge to a room > 104 > Take from the package.
- Happened: "600.00 left today", all 155.36 taken, posted to 3 Jan. Expected: counted against the day it was eaten, or at least the cashier told. This is a rule for the owner to decide.
- Files: segments/application/hotel.ts `chargePackage` (`tradingDay(now)`). Module: segments.

**Smaller (reproduced).**
- Open shift fills in the drawer somebody else has open: on 3 Jan Asha's form said "Pool bar" (Mansour's open drawer), "Left there last time: AED 0.00"; pressing Open shift was refused ("Somebody else has this drawer open"). Module: payments, pages/pos/shift.
- Audit 3 fault 9 (new date after midnight) also hits Room charges and Sunbeds and day passes: at 00:20 on business day 2 Jan, Room charges said "Nothing was charged to a room on this day" and the map showed 3 Jan. Files: pages/console/{hotel,beach}/page.tsx (`todayDate`). Module: segments.

#### Re-checked

| Earlier fault (audit 3) | Now |
|---|---|
| 1 package paid with no manager approval | still there (cashier took every package amount with no PIN) |
| 4 online booking shows price without charges | still there (150.00 chosen, 176.56 on the payment page) |
| 8 no hotel account, statement or payment screen | still there; Customer accounts "No customer accounts yet" while the hotel owed 1,645.32. Over two days the only statement is the day page twice; paid by manual journal entry (Bank / 1230), after which nothing on the room page says it is paid |
| 9 after midnight, new date | still there (day report), and on two more pages, above |
| 11 Z says "Moved to the safe 0.00" | still there (433.00 and 164.75 moved) |
| 14 columns do not add | still there: invoices Excel has no service or fee; sales report rows are 0.05 under the total (cash rounding) |
| 10 unrounded cash refund | not re-run (these refunds were of rounded cash bills and came out exact) |

Worked across midnight: business day on the 00:20 sales; allowance reset at the new day; tomorrow's paid and unpaid bookings showed on the map next morning; unpaid online bookings were freed; the open table bill and unpaid cabana carried over and were paid; a paid booking could only be cancelled after its refund; refunds of day-1 sales landed on day 2 in the drawer, ledger and VAT.

#### Not played, and why
- A real hotel system, card terminal, payment company, printer: none here. "Paper" is the print pages and on-screen reports; print layouts were not rendered.
- A real month end, a hotel check-out or a new guest taking the same room: the practice hotel's rooms never change.
- VAT filing and closing the books: the quarter has not ended.
- Till and waiter screens in Arabic: English only; Arabic looked at on room charges and the day report.


---

## Second round, record of day 3

### Day 3: one-person cafe on a phone, sign-up to first VAT return (Q1 2027)

Working copy a4/w3 (stage-4 73bc8a60 merged), real server on :4033 (4030 was already taken by a process I did not start), Chromium 390x844 with touch, one owner. Server and browser clocks shifted with a preload script: 2 Jan, 15 Jan, 10 Feb, 31 Mar 23:30, 1 Apr 00:30, 5-6 Apr, then 5 Jul. No product code changed. Scripts, screenshots, VAT Excel, audit file and invoice Excel are in a4/day3/. Database timestamps (created_at) kept real time.

**Verdict:** the VAT return adds up to the fil against every invoice, credit note, bill and expense, and a filed quarter holds. But a corrected bill does not correct stock cost, and the books undo the correction overnight.

#### What was played

All on screens; the API was used only for two read-only checks of the Q2/Q3 VAT figures.

| Step | Notes |
|---|---|
| Sign-up, guide (business, TRN, hours, VAT, 3 tables, sample menu), go live | kitchen screens, team, practise left for later |
| 4 suppliers (2 with TRN), 4 ingredients, 9 supplier bills over the quarter incl. one without TRN, one reverse charge, one with VAT not claimable, one typed wrong | |
| Rent with VAT (by hand, then repeating), licence and private dinner without VAT, DEWA with VAT | |
| Shifts on 2 Jan, 15 Jan, 10 Feb, 31 Mar/1 Apr: cash and card sales, company invoice at the till, card and cash refunds, back-office credit note, invoice reissued to a company | |
| Supplier credit for returned milk; 5 Apr: wrong bill corrected by credit; late March bill | |
| VAT Q1: drill-down, Excel, audit file, filed with reference; books closed to 31 Mar | |
| In the closed period: expense, cancel expense, supplier bill, manual entry, refund, invoice reissue, recurring cost from January, refiling | |
| 5 Jul: Q2 filed (payable 62.80), "paid" by manual journal entry | |
| Arabic: VAT, month end, expenses, bill, payments | looked at, no Arabic sale |

Not in scope of "pay": Q1 came out as a refund, so payment was played on Q2.

#### Numbers

| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| Sales 2 Jan (44+36+46+136+40) | 302.00 | report By day, drawer, card | 302.00 | yes |
| Drawers (2 Jan, 15 Jan, 10 Feb, 31 Mar, 6 Apr) | 430 / 344 / 392 / 340 / 278 | blind count | exactly right each time | yes |
| Q1 sales incl. VAT after 4 credit notes | 1,204.00 | report Q1, VAT box 1b | 1,204.00 | yes |
| Q1 output VAT (14 invoices 63.50 - 4 credit notes 6.19) | 57.31 | box 1b, drill-down, Excel, audit file, report | 57.31 | yes |
| Q1 net sales | 1,146.69 | box 1b, report, P&L | 1,146.69 | yes |
| Reverse charge | 200.00 / 10.00 | boxes 3 and 10 | same | yes |
| Box 9 before correction (bills 2,365 + expenses 15,600) | 17,965.00 / 898.25 | VAT page | same | yes |
| Box 9 after -900/-45 and late bill +60/+3 | 17,125.00 / 856.25 | VAT page, filed snapshot | same | yes |
| Bill without supplier TRN with VAT typed | refused | bill dialog | "VAT cannot be claimed..." | yes |
| Not-claimable VAT 2.50 | out of the return, 52.50 cost | box 9, account 6130 | same | yes |
| Q1 net VAT | -798.94 | VAT page EN and AR | -798.94 | yes |
| Accounts 2200 / 1500 at 31 Mar | 67.31 / 866.25 | trial balance | same | yes |
| Trial balance | balanced | accounts | 20,990.75 = 20,990.75; 32,037.75 = 32,037.75 | yes |
| Late bill 20 Mar entered after close | in Q2, marked late | Q2 box 9, month end | "From a period already filed" | yes |
| Cancelled DEWA expense after close | -600 / -30 in Q2, Q1 unchanged | VAT page | same | yes |
| Q2 (285.80 - 223.00) | 62.80 | VAT page, filed | 62.80 | yes |
| Invoices page, sales after refunds | 7,206.00 | invoices, invoice Excel | 7,206.00 | yes |
| Owed to suppliers | 2,096.75 | pay suppliers, account 2000 | same | yes |
| Stock value after correcting GR-141 | books and stock page agree on the corrected cost | stock page / account 1400 | 2,605.00 / 1,705.00, then books forced to 2,605.00 | **no (fault 1)** |

#### Faults, worst first (all reproduced)

**1. Correcting a wrongly priced supplier bill does not correct the stock cost, and the next morning the books take the correction back.**
Harm: stock and profit overstated by the whole typing error (here 900.00); ingredient price stays 10x too high (beans "AED 1,000.00 per kg"), so dish costs built on it would be wrong (recipes not played).
Steps: bill for 1 kg coffee beans at 1,000.00 + 50.00, "Also add these goods to stock now". Open the bill, Record a credit note, amount 900, no quantity sent back. Open Stock; run the clock past 05:30; open Money > Accounts.
Happened: VAT and "owed to suppliers" corrected; Stock value stays 900 higher than account 1400; Prices still shows 1,000.00 per kg; at 05:30 the journal gets "Stock set to what it is worth 900.00" and P&L shows "Changes in what stock is worth -900.00". Expected: the credit lowers the cost of those goods (docs/modules/ledger.md: "Supplier credits lower the value of the stock too"). There is no other way to correct a bill (no edit or cancel).
Files: apps/api/src/modules/stock/application/sales.ts `onSupplierCredit` (returns early unless goods were sent back), purchasing/application/bills.ts, ledger/application/stock-worth.ts. Module: stock.

**2. There is no way to record that the VAT return was paid (or the refund received).**
Harm: a one-person owner files and stops; accounts 2200 and 1500 keep the quarter's figures for ever and the bank is wrong by the payment.
Steps: Money > VAT return > Mark as filed. No "paid" step on the page, month end or home. The only way found: Accounts > Journal > Manual entry with three lines (Dr 2200 285.80, Cr 1500 223.00, Cr Bank 62.80), which needs an accountant. Importing a bank statement and "Record it" takes one account per line (read in bank/page.tsx, not run). Files: apps/web/src/pages/console/vat/page.tsx, modules/tax, modules/ledger. Module: tax / ledger. (A gap.)

**3. The VAT page says reverse charge and imports are not recorded, while it records them.**
Harm: the text tells the accountant to add boxes 3, 6, 7 and 10 on the portal; those already filled would be declared twice.
Steps: enter a bill with "Service from abroad or reverse charge", open Money > VAT return. Boxes 3 and 10 show 200.00 / 10.00; below: "Imports and reverse charge (boxes 3, 6, 7 and 10) are not recorded here. Your accountant adds them on the portal." Same in Arabic, and after filing.
Files: apps/web/src/shared/i18n/locales/tax/{en,ar}.json `vat.note`. Module: tax.

**4. A bill entered after its date leaves that month's end asking for ever for a bill it already has.**
Harm: the month end shows "Supplier bills for all goods received: to do, AED -60.00" with "Do it" leading to a page where nothing is to be done; stock at the month's end is short of the goods; closing warns "still open".
Steps: on 5 Apr enter a bill dated 29 Mar with "Also add these goods to stock now"; Money > Month end > March. Goods are booked on 5 Apr, the bill on 29 Mar (Journal). Expected: goods received with the bill take the bill's date, or the delivery date can be set.
Files: apps/api/src/modules/purchasing/application/bills.ts / receipts.ts (`receiveNow`), ledger/application/month-end.ts. Module: purchasing / ledger.

#### Re-checked

| Earlier item | Now |
|---|---|
| Audit 2 day 4 #4, back-office "Refund" gives no money back, paper says "Difference refunded" | same (B1-CN-000003, 48.00). It now also shows in month end as "Every bill has its payment: to do AED -48.00", and "Do it" opens Payments, where nothing can be done; account 1240 stays -48.00 |
| Audit 3 #3, day report opens on the calendar day after midnight | same ("Day report 1 Apr, Nothing yet" at 00:30) |
| Audit 3 #7, allergen.eggs / allergen.peanuts | same |
| Audit 3 #24, emirate "DXB" on credit note | same |
| Audit 3 "not played": filing a VAT return, closing | played; works. A running period and overlapping filed dates are refused |

Closed period held: expense and manual entry dated March refused ("The books are closed for this date"); late bill and backdated repeating cost booked on the first open day and listed under "Arrived after the books were closed"; cancel and refund booked today; filed returns unchanged.

Seen, not counted: the supplier bills list and bill window show GR-141 as 1,050.00 "To pay" with no "left to pay" (Pay suppliers correctly says 105.00). The audit file lists no-VAT expenses (licence, private dinner) as standard-rated purchases with the category as invoice number; ask the tax agent. The VAT Excel has documents only, no box totals. Home shows "15 kitchen tickets are late" for a cafe that left the kitchen screen for later.

#### Not played, and why

- Real card terminal, printer, tax portal: none here. Card answers pressed by hand.
- Bank statement import, reading a bill from a photo, recipes and cost of goods, a VAT refund received.
- Arabic sale and Arabic paper; audit-file layout against the official one.
