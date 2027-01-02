# Audit 6: four walk-throughs on fresh companies

2 January 2027, production web build, server in development mode (practice payment company). `claude/stage-5` at aa0b6f43; the booking guest on `claude/venue-booking` at 6c49d462. Only reproduced faults are listed.

## Safety and money first

| # | Fault | Module | State |
| --- | --- | --- | --- |
| 1 | A booking and an order ahead are not linked: a paid order leaves the table's minimum unspent, and the booking's allergy does not reach it | reservations, ordering | open |
| 2 | A table's "New code" does not end visits already open from the old card | floor | open |
| 3 | A delivery whose answer was lost and is sent again is booked twice | purchasing | open |
| 4 | A dish cancellation sent again after a lost answer cancels a second one | ordering | open |
| 5 | A paid booking moved to a table without deposit no longer shows the deposit to guest or staff | reservations | open |
| 6 | A lost answer and a reload order or book twice | ordering, reservations | corrected on `claude/ordering-faults` |
| 7 | Dishes sell out only at zero stock, not when less than a portion is left; "Back on" at zero never lapses; the last portion can be sold to two phones at once | stock, catalog | open |
| 8 | With online payment off, phones still offer it | ordering | open |
| 9 | Waste, purchase orders and planned price changes are doubled by a lost answer | stock, purchasing, catalog | open |
| 10 | The guest is not told at cancelling what will be kept, and cannot see the allergy given on the booking | reservations | open |

## Fixed on `claude/audit`, with the screens' tests

Blank page after table cards; raw action names in Activity; bulk price change says what it leaves; cancelling a supplier order asks; price list starts at the pack; no dead-end Suppliers page for a store keeper; no empty Value column in the waste log.

The records of each walk follow.


---

## Walk-through: guest on a phone books a lounge table with a minimum, orders ahead (branch claude/venue-booking)

Setup: fresh database, fresh company "Marina Lounge" (lounge), practice payment provider, online shop on.
Rules set on screen: Terrace min AED 500, deposit 200, kept 100 on late cancel/no-show (24 h); Lounge min AED 300, no deposit.
Phone 390x844 touch. Clock about 15:30 UAE, 2 Jan 2027. Server stopped afterwards. No code changed, no git operations.

### Findings, most serious first

#### 1. Ordering ahead is not connected to the booking (safety and money). NOT a small fix.
The booking page and "my booking" page have no way to order food and no link to the menu. docs/EXTRAS.md E5 still says "idea". The only way is the online shop (/order/<branch>) with "For later".
a) Allergy: booked table 2 with allergy "milk" (Farah). Then ordered ahead in the shop: 1 Margherita for 22:00, same name and phone. Order accepted; the shop knows nothing of the booking's allergy, and the order carries none unless the guest enters it again.
b) Money: paid that AED 45 online, then seated the booking. Till on the table: "Spent AED 0.00 of AED 300.00". "Charge what is missing" would ask the full 300 on top of the 45 already paid.
c) Unpaid pre-order (Aisha, table 5): table order #3 shows minimum, deposit and allergy but nothing about her pre-order #1. Staff must find it and use More > "Move items to another table". After that it counts (45 of 500), keeps its time and prints the allergy.
Expected: a pre-order belongs to the booking (allergy, minimum, fired once at the table), or the guest and staff are told plainly it does not count.

#### 2. Shop: lost answer + reload sends the same food twice (money, kitchen). Medium.
Steps: /order/<branch>, add a dish, fill name, mobile, "For later" 20:00, "Place the order"; let the server take it (200) and drop the answer; reload; the basket is still there ("Not sent yet") but name, mobile and time are empty; "Place the order" again.
Got: two open orders, and two kitchen tickets for one pizza. First time: #1 held for 20:00 and #2 "new", cooking now (time was lost). Repeated with the time typed again: orders 6 and 7, both for 21:00. The guest sees only the second.
Without reload, pressing again is correctly taken once (order 5).
Files: apps/web/src/pages/guest/order/{checkout.tsx,cart.ts}. Module ordering (guest).

#### 3. Moving a paid booking to a table with no deposit hides the money paid (money). Smallish.
Steps: book Terrace table 7, pay AED 200, "Change time or guests", take a Lounge or Dining table, save.
Got: the guest page no longer mentions the AED 200 at all. The staff booking dialog shows no "Deposit paid" (day API says depositFils 0, depositPaidFils 0). The till does show "Deposit held: AED 200.00". Cancelling then refunds 200, and the guest's cancelled page says nothing about it.
Harm: host tells the guest nothing was paid; guest thinks the money is lost.
Expected: "Paid AED 200" stays visible to guest and staff while money is held, and the refund is said.
Files: apps/api/src/modules/reservations/application/host.ts:13 (only rows with depositFils > 0), apps/web/src/features/reservations/reservation-dialog.tsx:148, apps/web/src/pages/guest/booking/page.tsx:127.

#### 4. Cancel dialog does not say AED 100 will be kept (money). Small (text).
Steps: paid Terrace booking for tonight, "Cancel booking". Dialog: "Cancel your booking? Your table will be given to somebody else." (Arabic the same.) Confirming keeps AED 100 and refunds 100.
The page behind the dialog has the general sentence, but the dialog should say the amount kept and the amount returned.
Buttons are also "Cancel" / "Cancel booking" (Arabic "إلغاء" / "إلغاء الحجز"), easy to confuse.
File: apps/web/src/pages/guest/booking/page.tsx (ConfirmDialog), reservations locales guest.cancel_body.

#### 5. The guest never sees the allergy they gave (safety). Small to medium.
Booked with "peanuts". Neither the confirmation nor "my booking" shows it, and it cannot be added or corrected from the link (change offers time, party, table only). Staff side is right (host list, dialog, till, ticket). A guest who missed the chip cannot find out or fix it online.
Files: apps/web/src/pages/guest/book/page.tsx (Booked), guest/booking/page.tsx; GuestBooking contract.

#### 6. Booking: lost answer + reload books a second table. Small to medium.
Steps: fill the form, "Book my table", server takes it, drop the answer, reload, fill again, book.
Got: two bookings for "Bilal", same day and time, tables T1 and T2. Pressing again without reload is correctly taken once.
Expected: same phone + same day/time gives the existing booking, or asks.
File: apps/web/src/pages/guest/book/page.tsx:83 (request key lives only in the page); application/public.ts onlineBook.

#### 7. Smaller
- Inside the late window the "Change time or guests" button is just gone, with no reason or phone line. Small (text).
- Confirmation says "If you do not come, the fee is AED 100" and leaves out late cancellation; for a booking made today any cancel already keeps it. Small (text).
- Shop says "Sent. Order N is with the kitchen" for an order wanted hours later (ticket is held). Small (text).
- Till payment screen opens at "Still to pay AED 500" with the card button on the full amount although AED 200 is held; staff must remember to tap "Deposit" first (the order screen says "Deposit held", this screen does not until tapped). Small.

### Checked and correct (figures)
- Table list shows Lounge min 300.00, Terrace min 500.00, before choosing; terms 200 now / 100 kept shown before booking, in English and Arabic.
- Deposit: lost answer on "Pay deposit" and on the practice "Pay" (server answered 303, answer dropped) gave one payment of 200.00; page then showed "Deposit paid".
- Late cancel: 100.00 kept, 100.00 refunded. Early cancel after a move: 200.00 refunded in full.
- Staff see name, allergy, table "picked by the guest", minimum 500, deposit due/paid 200, fee 100 (English and Arabic).
- Seat (double click) opened one table order with allergy and 4 covers.
- Minimum charged once despite a dropped answer and reload: 45 + 455 top-up = 500.00.
- Payment: deposit 200.00 (double click, taken once) + card 300.00 = 500.00, invoice B1-000002.
- Moved pre-order ticket stayed held for its time, one ticket, allergy on it.

### Not played
Real payment company; unpaid booking running out after 10 minutes; no-show; event nights, "everything ahead" and per-guest rules; age tick (no alcohol licence set); changing rules after a booking; WhatsApp/e-mail messages (none connected); calendar file contents; venue server; booking sites; shop delivery; keyboard/accessibility. Arabic covered booking, paying, my booking, cancel dialog and the staff booking dialog, not the shop order.
No security weakness found in what was played.


---

## Walk-through: small cafeteria (tables, QR cards, phone ordering and payment)
Copy w2/cafeteria (claude/stage-5, aa0b6f43), development mode, own database reset, API on 4030 with MF_PUBLIC_URL=http://localhost:4030. Fresh company through the screens. No code changed.

### Findings, most serious first

1. MONEY - a guest's order is doubled after a lost answer. (ordering, guest phone; small-medium fix)
   Steps: phone at table 4, add 1 Date cake, Send to the kitchen; server takes it but the answer is lost. Phone says "No connection. Nothing is confirmed until you see it here", basket says "Not sent yet". Close the basket (or reload the page), open it, Send again.
   Happened: 2 x Date cake, AED 48 instead of 24, both went to the kitchen and onto the bill; I paid it and the receipt B1-000001 lists both. Same with Karak tea after a reload.
   Expected: one order. A second tap with the basket left open is the same request; after close or reload it is not.
   File: apps/web/src/pages/guest/order/checkout.tsx (request key lives in a useRef inside Cart; the basket itself is kept in sessionStorage, the key is not).

2. SAFETY - "New code" does not cut off phones that already scanned the old card. (floor + ordering; not a text fix)
   Steps: a phone has table 3 open; owner: Tables and floor plan > table 3 > New code ("The old card stops working at once"); on that phone add a dish, reload not needed, Send.
   Happened: "Sent. Order 1 is with the kitchen", even after that phone reloaded the page. A new scan of the old address is correctly refused.
   Expected: the table's phone visits end with the code, or the dialog says they go on (up to 4 hours, VISIT_HOURS.table). Harm: the "card was copied" case the button is for stays open for that time.
   File: apps/api/src/modules/floor/application/qr.ts replaceCode (changes the token only).

3. Phones are offered "Pay on your phone" when online payment is off or never set up. (ordering; small fix)
   Steps: guest ordering mode "Order and pay"; Till and online payment > Payment company = Off > Save; phone at table 5, reload.
   Happened: button still shown; guest picks amount and tip, presses Pay, then "Paying from the phone is not available here". Printed cards still say "order and pay"; Guest ordering page keeps "Order and pay" with no warning.
   Expected: no button, and a warning to the owner. File: apps/api/src/modules/ordering/application/guest/state.ts canPayOnline (table place never asks onlinePaymentsOn; bill.ts and shop.ts do).

4. Connections page says "Not yet tried for real" for online payment for ever. (setup/payments; small-medium)
   Steps: practice provider, till page Check connection = "It works"; pay two bills from phones; Settings > Connections.
   Happened: still "Not yet tried for real", and the card has no Check button (the page intro promises one). Expected: checked/used state shown. Files: setup/application/connections.ts (READ.payments needs a connectionCheck row, which nothing writes for payments: checkConnection refuses it and payments checkGateway records nothing). The same card shows the raw id ("stripe", "test") instead of "Stripe" (label).
   Also: a failed check on the till page is forgotten on leaving; guests are offered payment with never-verified keys.

5. Every table-card print ends with a blank A4 page. (floor print; small fix)
   Large and medium: 8 cards = 2 sheets, PDF 3 pages; small: 1 sheet, 2 pages; English and Arabic.
   File: apps/web/src/pages/print/table-cards/page.tsx; in the browser, `break-after:auto` on the last sheet gave 2 pages for medium.

6. Stripe takes a publishable key (pk_test_...) as "Secret key" and any text as webhook secret, saves them, shows "A key ending in 0000 is saved". Guest then gets "The payment page is not answering". (payments; small: check the prefix the hint already names for sk_ companies)

7. "New code" with the answer lost: dialog stays, no "No connection" message seen, though the old card is already dead. An owner who presses Cancel believes nothing changed and leaves a dead card on the table. (floor; small)

8. Receipt shows Total AED 48.00, Paid AED 53.00 with no tip line. (ordering receipt; small)
9. Practice payment page in Arabic says "Bill 3" in English. (payments; text)
10. Saving the payment company (including switching it Off) gave no "saved" message and Off asks no confirmation, while Disconnect on Connections does. (payments; small)

### Checked and right
Sign-up, setup guide steps 1-4 and 6, sample menu. "Make the tables" with request dropped, then answer dropped: 8 tables, once. Cards: 8/8 codes decoded from the printed PDF in all three sizes, Arabic order matches position for position and each table number has its own address; nothing cut off on the looked-at sheets; Arabic page fits a 390 px phone. Scan opens the right table. Order with request dropped: told no connection. Practice pay with lost answer on /guest/pay then retry, and lost answer on the confirm then reload: charged once (AED 53), one invoice; Payments total 53 then 61. Decline in Arabic says nothing was taken. Payments turned off while a guest was on the practice payment page: their payment was still recorded once. New scan of an old code refused.

### Figures
Order AED 48.00 + tip 5.00 = paid 53.00; second bill 8.00; no VAT (company not registered).

### Not played
Real payment companies: outbound calls are not reachable here, so "keys refused" wording and hosted pages were not seen (Stripe check answered "did not answer"). Only Stripe was saved with wrong values; the other forms were only read. Refunds, Tabby/Tamara/Aani, online shop, kiosk, venue Wi-Fi second code, medium/small cards with a logo or brand colour, scanning with a real camera (codes read by a decoder from the PDF raster).


---

## Storekeeper walk-through (branch claude/stage-5)

The setting is called "Mark sold out when stock runs out" (Sold out screen, `/sold-out`), not "the menu follows the stock".
Accounts: owner (sign-up on screen), storekeeper "Salim" (role Store keeper, added on screen). Menu and tables set up by API.
Scripts and screenshots: `w2/storework/`. Server stopped. No product code or git changes.

### Findings, most serious first

1. Receiving: a lost answer books the delivery twice. Small fix: no (needs a request key). purchasing
   - Steps: Receive delivery, order 1 (chicken 2 boxes ordered, 1 accepted; lemon 3 ordered, 2 accepted), "Save delivery"; server gets it, answer dropped; screen says "No connection to the server."; press again.
   - Got: two deliveries of AED 302.30; chicken 10 kg (true 5), cola 48, rice 40 kg, bread 120, lemon 4 L; value AED 604.60 (true 302.30); order shows "Received" although it was short. Both then offered for billing as identical lines "Delivery of 2 Jan 2027, AED 302.30".
   - Expected: one delivery. No way found to void it; only a count (manager approval) corrects stock.
   - Screen `apps/web/src/pages/console/purchasing/receive/page.tsx`; module `apps/api/src/modules/purchasing`.
2. Cancelling a dish: a lost answer cancels a second one. Small fix: no. ordering
   - Steps: till, line "3x Cola" sent; Cancel item, quantity 1, reason, "No, not started"; server gets it, answer dropped; dialog stays with no message at all; press "Cancel item" again.
   - Got: two colas cancelled, bill AED 5.25 instead of 10.50, two cans returned to stock. The guest is still drinking them.
   - `apps/web/src/features/ordering/order-dialogs.tsx`, `apps/api/src/modules/ordering/application/lines.ts`.
3. Dishes do not sell out when there is not enough for a portion; only at zero or below. Small fix: no. stock/catalog
   - Steps: chicken 430 g; guest orders 2 sandwiches (180 g each), 70 g left: sandwich (and plate, 250 g) still orderable; a third order is accepted; chicken -110 g.
   - Also the way back: receive 0.15 kg (40 g on hand): Chicken plate (needs 250 g) is on sale again.
   - `stock/domain/stock.ts` `crossings`, `stock/application/movements.ts` `dishesWith`.
4. The last portion is sold twice. Small fix: no.
   - Steps: 1 cola can; two guest phones at different tables press "Send to the kitchen" together. Both "with the kitchen"; stock -1. (Only a manual countdown is locked.)
5. "Back on" for an "Out of stock" dish keeps it on sale for ever while stock stays at or below zero. Small fix: no.
   - Steps: cola at 0, Sold out screen, "Back on", sell twice: stock -2, dish still available, never marked again. No warning that stock will not take it off again until stock has first gone above zero.
   - `catalog/application/availability.ts` (action 'available' sets stockBlock out=false; no new crossing follows).
6. Waste: a lost answer records it twice. Small fix: no. stock
   - Record waste 11 colas, answer dropped, Save again: two rows of 11; 24 became 2, not 13. `pages/console/stock/log`.
7. New purchase order: a lost answer makes two identical orders ("Order 1" and "Order 2", AED 398.80 each), both "Ready to send". Small fix: no. purchasing
8. A delivery price unlike the order is accepted without a word. Order 92.50 per box, typed 97.50 at receiving: no warning, and it became the ingredient cost (19.50/kg) until the owner's bill at 92.50 corrected it to 18.50. Small fix: yes (show "ordered at AED 92.50" beside the field).
9. "New order" and "Delivery without an order" leave the price empty although the supplier's price list has it; the button reads "Save order (AED 0.00)", disabled, with no reason given. The storekeeper must know prices by heart. Suggested orders and receiving an order do fill it. Small fix: yes.
10. Price list: choosing an ingredient selects the unit "kg"/"pcs"/"L", not the pack (Box, Case); the field says "Price of one pack", so a box price is easily saved per kg. Small fix: yes (default to the first pack, as the order form does).
11. The till that sold the last portion still shows the dish as available when the order is reopened (seen 8 s later); pressing Send is refused "Cola has run out" and leaves "1 item not sent". A full reload, or a till left open on the order while a guest buys, shows "Sold out" correctly. Small fix: probably (refetch the menu on opening). web ordering
12. "Cancel order" on a purchase order cancels at one tap, no confirmation and no undo. Small fix: yes.
13. "Earlier deliveries" and the bill's "Deliveries this bill covers" show only date and amount, so two of one day look alike (no delivery number, note number or time). Small fix: yes.

### Storekeeper: what he cannot reach but needs

- Sold out screen (`/sold-out`: "You are not allowed to do this"): cannot see which dishes his stock has taken off, nor switch one off. Nothing else shows it to him.
- Suppliers and prices (manager/accountant only): the empty Suppliers page says "Add who you buy from, or import your list from Excel" but has no button for him (small text fix). The supplier panel gives him 13 editable-looking fields and no Save (small fix: show read only).
- Recipes (manager only): "You are not allowed to do this". The task expected him to set them up; done here as owner.
- Approving his own count: manager only (reasonable).

### Can see, should the owner know

- He sees no stock cost or value (stock list, log, count: correct).
- He does see supplier prices, order totals, each delivery's value, and the menu entries "Supplier bills", "Compare prices", "Rebates" (bills list was empty when checked as him, so amounts there were not seen).
- The waste log shows him a "Value" column that is always empty (small fix).
- Arabic phone: pack names (Box, Case, Bag, Tray, Bottle) stay English; no field for an Arabic pack name.

### Checked and right

- Units: box 5 kg, case 24, bag 20 kg, tray 30, bottle 1 L; recipe in kg and L converts correctly.
- Order 2x92.50 + 28.80 + 110 + 2x24 + 3x9 = 398.80. Delivery 97.50 + 28.80 + 110 + 48 + 18 = 302.30.
- Unit costs 19.50/kg, 1.20, 5.50/kg, 0.80, 9.00/L. Dish costs 4.31, 5.70, 1.20, 0.90; food cost 17.2%, 14.3%, 24%, 6%.
- Count after the double receipt: -20 kg, -5 kg, -60, -24, -2 L, value AED -302.30; approved, stock and value exact.
- Count on the phone: entries survive reload and offline ("Kept on this phone") and arrive once.
- Receiving, request dropped before the server: message shown, nothing saved.
- Delivery 0.15 kg at 19.50 = 2.93. Sales: 180 g and 1 bread per sandwich; 1 can per cola.
- Cancel "not started" gives the can back and the dish returns on till and phone; "Yes, it is waste" keeps it used.
- Stock at zero or below: "Sold out" on till, guest phone and Sold out screen; receiving brings it back.
- Manual "Until I switch it back" stayed after receiving.
- Bill GF-1001: 92.50 + 4.63 VAT + 28.80 + 1.44 = 127.37; chicken cost 18.50/kg, 4.86 kg = 89.91; stock value 262.71.

### Not played

Lost answers on bill entry, count "Finish", till send and guest send; voiding a whole bill or a guest cancelling an order (only line cancel); two staff tills racing (two guest phones and one till were used); venue server; transfers, preparation, staff meals, options/sizes/set menus, recalls, substitutes; bill reading from photo; Arabic was looked at only for stock, receive, count, orders and log (phone).


---

## Walk-through: manager changes prices during service (working copy w2/manager, branch claude/stage-5)

Setup: fresh company, branches Marina and JBR, a separate Manager account (Maya), fixture menu and tables. Price work done on screens.
Open at the time: sent unpaid orders, a set meal, a held course and a saved unsent line, two tills with baskets, a table-QR phone basket, an online-shop basket.

### Verdict on the money
Nobody was charged a price that was not on their screen. Sent and saved lines kept their price; baskets not yet sent moved to the new price.
The online shop refused a stale total ("A price changed") and then showed the new one. Problems are mostly in the record of who changed what.

### Findings, most serious first

1. A planned price change is recorded as made by "System", not by the person who planned it. [catalog, small]
   Steps: Dishes and drinks > Change several dishes > Latte + Margherita, 30.00, a date > Plan. Let the day come. Prices and offers > Price history.
   Got: "AED 22.00 -> 30.00, By System" (Margherita 52.00 -> 30.00 likewise); Activity also says System. Expected: Maya.
   Harm: the owner cannot tell from the history who cut a price. The name is stored (planned_change.by_name) but not carried over.
   File: apps/api/src/modules/catalog/application/items-edit.ts (applyDueChanges > apply > recordPrices uses ctx.actor).
   (Day passing simulated: I set on_date to today and cleared the job_run row in my own database.)
2. "Do not make it" on a planned change leaves no record at all: nothing in Activity, and the entry vanishes from the list. [catalog, small]
   Expected: who cancelled which change, and when. File: same, cancelPlanned has no ctx.audit.
3. Planning with a lost answer, then pressing again, makes two identical planned changes. [catalog, small]
   Steps: intercept POST items-edit so the server gets it and the answer is lost: "No connection to the server"; press "Plan it for 1 dish" again.
   Got: two "8 Jan 2027 Mojito AED 65.00" rows. Harm: they are separate rows, so cancelling one leaves the other to change the price.
4. Special, branch and channel prices (and happy hour) have no usable history. [catalog, not small]
   Steps: Prices and offers > open "JBR latte" (25.00) > set 40.00 > Save. Activity shows only "Saved an offer or special price / JBR latte";
   Price history has nothing. The old 25.00 and new 40.00 appear on no screen. A set-meal surcharge (20.00 -> 30.00) is also missing
   from Price history (only "Changed a menu item"). Files: catalog/application/prices.ts savePriceRule, items.ts save.
5. Activity log shows raw keys "catalog.change_planned" and "catalog.items_changed", in English and Arabic. [text, small]
   File: apps/web/src/shared/i18n/locales/catalog/{en,ar}.json (audit.change_planned, audit.items_changed missing).
6. The waiting list of planned changes does not say who planned it or the old price, is only on Dishes and drinks (not on Prices and offers,
   where a manager looks for price changes), and made changes disappear from it. [catalog, small]
   File: apps/web/src/features/catalog/items-edit.tsx (PlannedChanges).
7. Open baskets are repriced without a word. [ordering, small: a notice]
   Table-QR phone: "Send to the kitchen - AED 65.00" became 71.50 by itself. Till basket 80.00 -> 86.50 the same way.
   The new figure is what is charged, but a guest or waiter who already read out the old total is not told.
   Files: pages/guest/order/checkout.tsx, features/ordering/order-screen.tsx.
8. "Change many prices" leaves extras, size surcharges, set-meal surcharges and special prices as they were, and the preview does not say so.
   After +10%: Large still +15.00, Oat still +4.00. A website price of 55.00 stays 55.00 when the usual price moves. [catalog, text small]

### Smaller / policy, for a decision
- Happy hour "50% off drinks" at JBR gives latte 15.00 (half of the company 30.00), ignoring the JBR price of 40.00. The screen says
  "the timed one wins", but not that the percentage is taken off the company price (checked by the sellable-menu API).
- A saved, unsent line keeps the price it was saved at however late it is sent (60.00 sent after the price was 67.00). The same would let
  a happy-hour price be parked (a 19.00 repeat-round line stayed as saved; sending it after 18:00 not played).
- Lost answer on "Change 5 prices": "No connection to the server", then on retry "Prices changed in the meantime". Never says it was
  applied. It was applied once only (good).
- The online basket keeps showing "A price changed. Look at your order once more." after the new total is already on the button.
- Arabic Price history lists dish names in English and "System" untranslated.
- From code, not reproduced: a planned change has a date only and applies after calendar midnight (within 15 minutes), so it lands in the
  middle of a Friday bar night, not at the next business day.

### Figures checked (all to the fil)
- Bulk +10% to 25 fils: 20.00->22.00, 45.00->49.50, 55.00->60.50, 320.00->352.00, 59.00->65.00 (64.90 rounded). Applied once.
- Before change, kept after: T1 60.00 + 2 x 24.00 = 108.00; set lunch 59.00; T5 20.00 + 45.00 + 60.00 = 125.00.
- After: T2 till 64.50 + 22.00 = 86.50 charged; table guest 49.50 + 22.00 = 71.50 charged.
- Online shop: basket at 49.50, price to 52.00, Place refused, then shows 52.00; website special 55.00 shows 55.00.
- Happy hour 50% drinks: counter 2 x 11.00 = 22.00 on the pay page. Repeat round: 45.00 + 2 x 19.00, order total 191.00.
- Printed menu Marina: 52.00 / Large 67.00, latte 22.00, mojito 60.50, steak 352.00 per kg, lunch 65.00 (matched the menu then).
- Arabic +5% preview: 31.50, 68.25, 31.50, 63.50, 369.50.
- Arabic price screens (offers list, bulk, history) showed the same figures. No page errors seen.

### Not played
Delivery-app orders and their channel prices, card payment of an old bill, printed unpaid bill on paper, guest pay-first online order,
venue server sync of prices, menu version restore, item-level and option price edits from Sizes and extras, happy hour ending at its
clock time with baskets open, Arabic guest phone.
