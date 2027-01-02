# Audit 2: whole days through the product

`claude/stage-4` at cfd884f, played on 2 January 2027. No product code was changed. This file is on `claude/audit` (the session may push only there).

Written as the days are finished; counts and the ordered fault list follow.


---

## Day 2: full record
## URGENT

**A minimum-spend shortfall charged early is never taken back when the table orders more: the guest overpays.** (Fault 1.) Reproduced: minimum AED 2,000, drinks AED 1,525, bill AED 3,500. Correct bill: AED 2,000.

### Day 2: licensed nightclub (stage-4 cfd884f, real server on :4030, Chromium)

The real clock was Sat 2 Jan 2027, about 08:35 to 08:55 Dubai. The branch closing hour was set to 10, so every sale is "after midnight" of Friday's night (business day 1 Jan).

#### What was played (steps, screen or API)

| Step | How |
|---|---|
| Sign up Velvet Night Club (nightclub + shisha, both licences) | screen |
| TRN, closing hour, menu, 6 tables, 5 staff, permits, ingredients, recipes, opening stock by supplier bill | API |
| Night settings, plan and publish night (capacity 20, cover 100, credit 60, fee 500), VIP minimums (table 1: 3,000; table 2: 500 a head), promoter (20 a guest + 10%), guest list with cut-off | screen |
| Door in Arabic on a phone: walk-ins, wristbands, ID seen, list with plus-ones, late guest with manager PIN, out and back, refusal under age, capacity 20 | screen |
| Shift with AED 500 float, cover paid cash and card, one cover left unpaid | screen |
| Bar tabs, entry credit, comp, drink token (and reuse), card hold, walk-out with PIN, write-off, empty tab cancelled, free bill closed | screen |
| VIP: deposit 1,000, keep and seat table, bottle, shisha item, charge shortfall, order more, cancel the top-up | screen |
| Shisha refused out of hours, special hours switched on, session and coal; cloakroom; kept bottle | screen |
| Guest on table QR (EN and AR) orders a bottle; waiter accepts; cashier takes card | screen |
| Blind count and close; night profit, home, shifts, invoice in Arabic | screen |
| VAT return, statements, trial balance, stock, discounts/voids/sales reports, closing-hour rollover | API (reports also opened on screen) |

#### Numbers

| Figure | Expected | Where read | Actual | Agrees? |
|---|---|---|---|---|
| Inside after door play | 2+4+2+3+1 = 12 | door | 12 | yes |
| Over capacity (12+9 > 20) | refused | door | 409 at_capacity | yes |
| Cover bills | 200, 200, 300 | door and till | same | yes |
| Gross sales, 8 invoices (one is zero) | 7,000.00 | invoices, sales report | 7,000.00 | yes |
| VAT 5% inside, per invoice | 333.33 | VAT box 1b, account 2200 | 333.33 | yes |
| Net sales | 6,666.67 | VAT, ledger, home, night | 6,666.67 | yes |
| Card | 200+75+1,500+2,000+500 = 4,275 | day report, account 1200 | 4,275 | yes |
| Cash incl. deposit | 200+1,000+1,525 = 2,725 | day report | 2,725 | yes |
| Drawer | 500+2,725 = 3,225 | blind count, Z, account 1010 | 3,225, exact | yes |
| Deposit 1,000 | applied to table 1 | invoice B1-000006 | Deposit 1,000 + card 2,000 | yes |
| Business day of all invoices and the shift | 1 Jan | invoices, shift list, home | 1 Jan | yes |
| Walk-out | 500 taken from card, 1,025 unpaid | tabs, night report, notification | same | yes |
| Vodka bottles | 12-4 = 8 (5,600 ml) | stock | 5,600 ml | yes |
| Rum, cola, tobacco | 4,000 ml, 45, 1,980 g | stock | same | yes |
| Cost of goods sold | 1,225.00 | ledger, profit | 1,225.00 | yes |
| Stock asset | 3,093.00 | account 1400 | 3,093.00 | yes |
| Input VAT | 215.90 | VAT box 9, account 1500 | 215.90 | yes |
| Home net profit | 5,441.67 | home | 5,441.67 | yes |
| Promoter Rami | 7x20 + 10% of 2,857.14 = 425.71 | night profit | 425.71 | yes |
| Night profit | 6,666.67-500-425.71 = 5,740.96 | night profit | 5,740.96 | yes |
| Comps and tokens at menu value | 75 + 75 = 150.00 | night profit | **90.00** | **no (fault 2)** |
| Wristband credit after comp | 45.00 left | credit lookup | **0.00** | **no (fault 2)** |
| Table 2 bill after ordering more | 2,000.00 | order screen | **3,500.00** | **no (fault 1)** |

### Faults, ordered by harm

#### 1. Shortfall top-up stays after the table orders more; once cancelled it cannot be charged again
- Harm: the guest is overcharged, or the club loses the shortfall with no warning.
- Steps: /pos/vip, keep table 2 (500 a head), 4 guests, They have arrived, send a Cola, back to /pos/vip, "Charge the shortfall" (1,975.00, one tap by a waiter, no confirmation). Then add a Vodka bottle and Send.
- Happened: bill AED 3,500.00, meter "Spent 3,500 of 2,000, Minimum reached". Expected: the top-up shrinks to 475.00, or is only added when the bill is closed.
- Second half: a manager cancels the top-up line. The table still shows "Shortfall charged" with "475.00 to go" and no Charge or Let it go button. The party paid 1,525.00 against a 2,000.00 minimum and no shortfall notification was raised (the listener skips any booking whose shortfall is not "none").
- Files: apps/api/src/modules/nightlife/application/vip.ts (shortfall, spendMeter), application/listeners.ts (noteOrderOver), apps/web/src/pages/pos/vip/page.tsx.
- Package: nightlife.

#### 2. A comp on a bill that used entry credit burns the guest's credit and under-records the give-away
- Harm: the guest loses paid drink credit. The manager's nightly free-drink limit and the night report count too little, so the limit can be passed.
- Steps: paid cover for 2 (credit 120). Tab, Mojito 75, "Same again", "Use entry credit" (total 30, each line shows 15). As manager, "Comp" one Mojito.
- Happened: total 0 (both drinks free), wristband credit left 0, comp recorded as 15.00 (limit used 15.00; night report "given free" 90.00 with one 75.00 token). Expected: comp 75.00, 45.00 back on the wristband.
- Files: nightlife/application/comps.ts (lineOn/giveComp use line.amountFils, which is after the order discount), application/door.ts (useCredit writes a fixed amount that is never revisited).
- Package: nightlife.

#### 3. Staff get no age or ID prompt for alcohol, including when a guest's phone promised one (audit C7/D5: NOT fixed)
- Harm: alcohol served to someone under 21.
- Steps: add a Vodka bottle on the order screen or a bar tab: no prompt. Or open a table QR, order the bottle (the phone says "Our staff will check your ID before serving this"), then as waiter tap "Accept and send": no mention of ID or age, ticket goes to the bar.
- Shisha session start does ask for an 18+ tick; adding the shisha menu item to an order does not.
- Files: apps/web/src/features/ordering (order screen, guest-order accept), pages/pos/bar/page.tsx.
- Package: ordering-faults.

#### 4. Discounts report puts comps and written-off walk-outs under the waiter, and gives a write-off no reason
- Harm: the owner cannot see who gave money away; an honest waiter looks responsible.
- Steps: waiter opens a tab, manager writes off its walk-out (or comps a drink). Reports, Money, Discounts.
- Happened: "B1-000008 | Wael | 1,025.00 | reason - | approved -" although Mansour wrote it off. "B1-000003 | Wael | 150.00 | Comp: birthday, Entry credit 101" although Mansour gave the comp; no approver. Expected: the person who gave it and "Walk-out".
- Files: insights/application/reports.ts (discounts builder uses the sale's staff_id), ordering/application/checks.ts (settleShort inserts a discount but emits no ordering.discount_given).
- Package: insights (report), ordering-faults (event).

#### 5. Guest menu shows "Entry AED 0.00" and "Minimum spend top-up AED 0.00, priced by weight"
- Harm: guests see internal charge items with a wrong text, in both languages.
- Steps: put the two open-price items the night settings ask for on the live menu, open a table QR.
- Happened: both listed with "Ask our staff: priced by weight" (EN and AR). Expected: hidden from guests, or at least not "by weight".
- Files: ordering/application/guest/menu.ts:51 (`soldBy !== 'portion' ? 'by_weight'`).
- Package: guest-rest.

#### 6. Pay screen for a free bill says it "is being paid right now" and offers nothing
- Harm: cashier thinks someone else is taking the money; tab looks stuck.
- Steps: tab whose total became 0 (fault 2 steps), tap Pay.
- Happened: "AED 0.00 | The whole bill is being paid right now. Finish or close the payment beside this." The way out is order screen, Bill, "Close, nothing to pay". Expected: that button, or those words, on the pay screen.
- Files: apps/web/src/pages/pos/pay.
- Package: till.

### Checked and working
- Audit D1 (guest phone VAT sentence): fixed here, reads "Prices include 5% VAT".
- Late listed guest needs a manager PIN; walk-out needs a manager PIN; a used token is refused; capacity holds.
- Nightclub with "shisha" venue type: shisha refused outside 10:00 to 00:00 until the special licence is ticked.

### Seen, not counted as faults (for the lead)
- The unpaid AED 300 cover (3 people inside) appears on the till and door only: the shift closes without mention and the night report has no "unpaid cover" line.
- A deposit is not tied to a VIP booking; the cashier picks it by its typed name.
- A shisha session is not tied to an order, so nothing shows whether it was billed; table 1's session kept running after its bill was paid.
- Promoter commission and performer fee are in the night profit only, not in the books or anything payable.
- The 500 taken on the walk-out had no tax invoice until the manager wrote the rest off.
- Invoices for sales after midnight print supply date = business day (1 Jan) and date 2 Jan. At a month or quarter end this moves VAT to the earlier period; worth a tax agent's view.
- Opening float with an empty safe leaves "Cash in the safe" at -500.00.

### Not played, and why
- Month or quarter boundary and a real wait past midnight: used the real clock with closing hour 10 instead.
- Entry tickets sold in advance, Ras Al Khaimah age 18, Sharjah, connected card terminal or real card hold (none exists), printers.
- Venue server offline, split bills on a VIP table, refunds of a cover, tips.
- Arabic was looked at on door, VIP, shisha, night profit, home, shifts, invoice and guest menu; bar, till and cloakroom screens were played in English only.



---

## Day 4: full record
## URGENT (money wrong or lost)
1. A back-office credit note or "Correct buyer details" on a catering invoice makes the event ask for the money again; the client is invoiced and charged twice and VAT is declared twice.
2. Refunding a meal that the hotel package paid sends a credit to the guest's room folio for money the guest never paid.
3. Card money is taken for a company bill over AED 10,000 and then lands "on no bill" (audit D2: not fixed).
4. "Refund" in Money > Invoices makes a credit note that says "Difference refunded", but gives no money back, and afterwards that money cannot be given back for that line.

### Day 4: hotel outlet in Dubai, then a catering event (commit cfd884f, copy w5, 2027-01-02)

#### What was played (steps, screen or API)
- API: sign up, company TRN, branches "Palm Hotel" (hotel_outlet, beach_club, DXB, alcohol) and "Palm Catering", staff, stock opening (AED 7,840.00), menu and recipes, tables, sunbeds.
- Screen: charges (service 10% on waiter/counter/phone, fee 7%, VAT on fee yes, fee on service yes, "VAT included, charges added"), hotel system "Practice", package BB AED 115 per person.
- Orders by API as the waiter. Screen as cashier: package, room charge with manager PIN, cash, card, sunbed booking, X and blind close. Room 101/105/130 package and room charges by API. Day pass by API.
- Screen as manager: refunds (room charge, package, full, sunbed).
- Screen as owner: catering inquiry, quotation, accept, deposit / part / final (company TRN, AED 11,000 after the address rule), pick list, credit note, print pages, VAT return, fee statement, e-invoicing, profit, reports, orders, shifts, day report.
- API: second event (AED 1,000) for e-invoicing. Screen: "Correct buyer details" on it, then "Take money" again.
- Arabic looked at: room charges, tax invoice, quotation, event page, VAT return.

#### Numbers (before the double-charge test and the AED 11,181.50 test, unless said)
| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| Breakfast ×2 + juice (menu 218.00) | 207.62 + service 20.76 + fee 15.99 + VAT 12.22 = 256.59 | order, pay screen, B1-000001 | same | yes |
| Other hotel bills | 111.82, 32.96, 200.09, 64.73, 177.72, 141.25 | order | same (cash 177.75) | yes |
| Sunbed 150 / 2 day passes 400 | 176.56 / 470.80 (cash 470.75) | pay screen | same | yes |
| Cashier drawer | 500 + 177.75 + 470.75 = 1,148.50 | close, day report | 1,148.50, exact | yes |
| Card / cash / account / room, day report | 317.81 / 648.50 / 345.00 / 331.19 | day report | same | yes |
| Payments net, hotel | 1,297.64 | Money > payments | same | yes |
| Hotel owes (room + package − reversals) | 507.89 | Room charges page, ledger 1230 | 507.89 both | yes |
| Stock used: eggs, bread, juice, wine | 14, 11, 2.2 l, 0.45 l; cost 64.00 | stock movements, ledger 5000 | same | yes |
| Catering parts 3,000 + 2,000 + 11,000 | 16,000.00; VAT 142.86 + 95.24 + 523.81 = 761.91 (761.90 on one invoice; rounding per part) | invoices | same | yes |
| Credit note, chafing dishes | 687.50, VAT 32.74 | credit note print | same | yes |
| VAT return box 1b | 15,809.67 / 790.49 | VAT return, ledger 2200 | same | yes |
| Fee / service charge, January | 80.23 / 104.20 on 9 bills | fee statement, ledger | same | yes |
| Net sales | 17,530.00 | home, reports | same | yes |
| Profit page sales | net + service = 17,634.20 | profit | same | yes |
| Guests (covers) | event guests once each (100 + 10 + tables) | report "by day" | 334: a 100-guest event counts 300 | NO (fault 10) |
| After fault 1: bank / VAT for a 1,000.00 lunch | 1,000.00 received, VAT 47.62 | ledger | 2,000.00 received; two standing invoices B2-000005 and B2-000006; VAT 47.62 twice | NO |

#### Faults, ordered by harm

**1. Catering: a correction in the back office makes the event ask for the money again.** URGENT.
Steps: catering event, accept, take all (B2-000004, 1,000.00). Money > Invoices > the invoice > Correct buyer details > choose emirate Dubai. Open the event.
Seen: "Invoiced AED 0.00 · still to pay AED 1,000.00", with "Take money". Pressing it issues B2-000006 beside the replacement B2-000005; bank and VAT are booked again. Expected: the replacement invoice stays on the event, nothing due.
The same happens after an ordinary credit note (B2-CN-000001: event says 687.50 still to pay for dishes that were not delivered).
Files: segments/application/catering.ts `onEventCredit` (counts the credit, ignores `replacesInvoiceId`, treats a credited part as not yet invoiced). Fix: segments.

**2. A package refund is sent to the guest's room as a credit.** URGENT.
Steps: hotel system Practice; bill 256.59: package takes 230.00, 26.59 to room 104. Refund only the juice (32.96) on the till.
Seen: two postings SENT to the hotel for room 104: 26.59 and 6.37 with package code BB (reference TEST-8c6962cd), shown "Given back · At the hotel". The 6.37 was never on the room (the hotel is billed for the package). Expected: the second one reduces what the hotel is billed and is not sent to the room.
Files: segments/application/hotel.ts `onRefund` → `addPosting` (`send` excludes only kind 'package'; a reversal of a package is kind 'reversal'). Fix: segments.

**3. Company bill over AED 10,000 at the till: card money on no bill.** URGENT. Audit D2: NOT fixed.
Steps: order 100 × breakfast (11,181.50); on the bill give company name + TRN (there is no address field); Pay > Card > Approved.
Seen: money is taken, then "Money received, on no bill … the bill was already paid or has changed", which is not the reason (stored problem: buyer_address_needed). "Put it on the bill" does nothing visible, every time. The way out found: remove the company from the bill (done by API), then "Put it on the bill" with a manager PIN: the company gets a simplified invoice without its TRN. Expected: the till asks for the address before any money is taken. Cash was not tried.
Files: web features/ordering/bill-dialog.tsx; tax/application/issue-invoice.ts; the payment doubt text. Fix: till.

**4. Back-office "Refund" returns no money and blocks returning it.** URGENT.
Steps: Money > Invoices > B2-000003 > Refund > only "Chafing dish" > Issue credit note. Print it. Open /pos/refund/<that invoice>.
Seen: the print says "Difference refunded 687.50"; no money moved. The till refund no longer offers that line (only by refunding everything else too). The 687.50 sits in "Bills not yet matched to a payment" with no screen that lists it. Expected: the dialog gives the money back or records it as owed and payable later, and the paper does not say refunded before it is.
Files: web features/tax/invoice-panel.tsx, tax credit note print, payments/application/refunds.ts. Fix: guest-money (with accounts-rest).

**5. Catering "Invoice" button is a dead link.** High.
Steps: any event with money taken > "Invoice". Seen: "This no longer exists." The page links `/print/tax-invoice/:id`; the route is `/print/invoice/:id`.
File: web pages/console/catering-event/page.tsx:179. Fix: segments.

**6. Catering invoices can never be e-invoiced as they are.** High.
Steps: Money > E-invoicing > switch on; take money on an event of a company with TRN and address.
Seen: "Data missing: the buyer's emirate is missing". The event form has no emirate. The only remedy offered is the buyer correction, which triggers fault 1. (The test company also lacks its trade licence number: that part is setup.)
Files: contracts/segments/catering.ts, web features/segments/event-form.tsx, segments/application/catering.ts (`buyer`). Fix: segments.

**7. A refunded sunbed stays booked and paid.** High (lost sale).
Steps: book A1, pay by card, manager refunds the whole bill on the till, Sunbeds > A1 > Cancel booking.
Seen: "This is paid. Give the money back before cancelling" although it was; A1 cannot be booked again that day.
Files: segments/application/beach.ts, listeners.ts (`paid` is set and never cleared; nothing listens to the refund). Fix: segments.

**8. The room-charge Excel tells reception to type package meals onto the room.** Medium.
Steps: Room charges > Excel after a package meal. Seen: status "Enter by hand" on package rows, where the screen says "Billed to the hotel". Typing them in charges the guest for what the package covers.
File: web pages/console/hotel/page.tsx export column `state`. Fix: segments.

**9. A room charge the hotel refused, then refunded, is still offered for sending.** Medium.
Steps: charge room 130 (practice system refuses), refund the bill.
Seen: the original still has "Send again" and "I typed it in", so a refunded bill can be put on the guest's folio; a reversal was also queued to the hotel for a charge it never accepted (refused too, here). Pressing "Send again" after the refund was not run.
File: segments/application/hotel.ts `onRefund`, `retryPosting`. Fix: segments.

**10. Catering guests are counted once per part invoice.** Medium.
Steps: 100-guest event paid in three parts > Reports > Sales by day. Seen: Guests 334 in all, of which the 100-guest event gives 300. "Deposit: …" / "Part payment: …" lines also show as dishes in best AND slowest sellers on Home.
Files: segments/application/catering.ts (`covers: quote.guests` on every part), insights. Fix: segments.

**11. Smaller.** (a) "Charge to a room" has no tip field; the API takes one (segments). (b) Pick and hire lists show English names in Arabic although the quote has Arabic ones (segments). (c) Room charges "Total for the day" includes the refused 64.73 charge before its refund (segments).

#### Gaps and questions (not counted as faults)
- Who owes what: the hotel's 507.89 is right, but there is no statement per month and no screen to record the hotel's payment (only a manual journal or a received cheque). The ledger note already says no list of account customers exists. accounts-rest.
- The package covers any item on the bill, wine included. Ask the owner whether breakfast packages need an item or hour limit.
- Sunbeds and day passes carry service charge and municipality fee like food (150.00 shows on the map, 176.56 is charged). Ask a tax agent.

#### Re-check of the first audit
- D2: not fixed (fault 3). Other known faults are not on this day's path and were not re-run.

#### Not played, and why
- A real hotel system, e-invoice provider, card terminal, printer: none exists here.
- E-invoice XML content: every document stayed "Data missing".
- Filing the VAT return, closing the quarter: the quarter has not ended.
- Catering stock: events take no stock (known, segments note), so event food cost is zero in profit.
- Catering drawer close: not done; ledger cash in tills 3,248.50 = 1,148.50 + 2,100.00.
- Guest phone, kitchen screens: not part of this day.
