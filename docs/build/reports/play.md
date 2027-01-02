# Play report: seven venues, one day each

Build: `claude/stage-5` 236fa0bc, production build, played in Chromium against the seeded demo venue of each kind, each on
its own database. Seven players worked at once, one per venue. Money and guest-harm faults went to the lead as they were
found. Faults already in `open-faults.md` or audit 7 are left out. Faults are numbered from 300;
a fault seen in several venues has one number.

## Limits of this run (read first)

- A "day" was one pass through opening, service and closing, played in about 15 real minutes around 22:00 Dubai time.
  **Nothing was tried across midnight or a change of business day.**
- Not every role was played in both languages on both desk and phone. Each venue's "Not tried" list says what was left out.
- Stock and food cost could not be checked by hand in most venues: the demo dishes have no recipes.
- Every fault was reproduced a second time by the player who found it, except where its entry says otherwise. #300 and #301
  were also found separately by a second venue. Sections V1 to V3 state the repeat in the steps, not on every line.
- No drive-thru car order was taken through to payment. No real printer, card terminal or delivery app exists here.

## Replays

A fault is marked "gone" or "still there" in the tables below, with the commit of `claude/stage-5` it was replayed on.
The full replay on c18e7652f is at the end. 273 and 276 were not replayed. One code on the card terminal is still
accepted on several separate bar tabs.

## Money and guest harm

How bad: **M** money or money figures, **G** guest harmed (food not made, made twice, or charged wrongly), **L** law.
"V1" to "V7" point to the venue section below, which has the full steps.

| # | How bad | Fault | Where |
| --- | --- | --- | --- |
| 300 | M G | Double press on "Take payment" or "Hold for later" at the counter makes two bills and two kitchen tickets — **gone** (c18e7652f) | V2, V5 (two venues) |
| 301 | M | Cash or card button pressed offline shows nothing; a reload loses the payment, otherwise it books itself later unseen — **still there** (c18e7652f) | V2, V4 (two venues) |
| 302 | M G | "Bills to pay" lists paid bills with their amount, and part-paid bills with the full total (near known 280) — **part gone, part still there** (c18e7652f) | V1, V3, V4, V5 |
| 303 | M G | Cake deposit is not taken off at pick-up: guest pays it twice — **still there, changed** (c18e7652f) | V7 |
| 304 | M G | Pay screen offers every customer's deposit against any bill — **gone** (c18e7652f) | V7 |
| 305 | M G | A cake with a required size can never be collected; the deposit is stuck — **gone** (c18e7652f) | V7 |
| 306 | M G | Online pre-order for a later day is missing from "To make" and Advance orders — **gone** (c18e7652f) | V7 |
| 307 | M | A pre-order for days ahead is charged tonight's end-of-day price — **gone** (c18e7652f) | V7 |
| 308 | M | A deposit larger than the order is accepted — **gone** (c18e7652f) | V7 |
| 309 | M | A used deposit is counted twice in the Payments total — **gone** (c18e7652f) | V7 |
| 310 | M G | Bill smaller than the booking deposit: the rest stays held and nobody is told — **gone** (c18e7652f) | V3 |
| 311 | M G | Booking deposits carry no guest name, date or booking: the wrong guest can be refunded — **gone** (c18e7652f) | V3 |
| 312 | M | A fully refunded bill still accepts a card-slip tip — **gone** (c18e7652f) | V3 |
| 313 | M | Day report counts the float and expected cash once per shift on the same drawer (seen once in the browser, confirmed by reading `payments/application/reports.ts`) — **gone** (c18e7652f) | V3 |
| 314 | M | Double press on "Close shift" closes it and opens a new shift — **gone** (c18e7652f) | V3 |
| 315 | G | Tomorrow's booking can be seated tonight, with no way back — **still there** (c18e7652f) | V3 |
| 316 | G | Waiter's "Send" offline shows nothing; a reload then drops the order — **still there** (c18e7652f) | V3, V2 |
| 317 | M | Twin bar tabs from a double press on "Open tab" record one card hold twice — **gone** (fc271147) | V4 |
| 318 | M | Closing the empty twin tells staff to release the hold the real tab relies on — **done** (c18e7652f) | V4 |
| 319 | M | Refund list shows no prices: a happy-hour and a full-price drink look the same — **still there** (c18e7652f) | V4 |
| 320 | M | Card refund asks the manager PIN again after the terminal paid out; closing it records nothing — **still there** (c18e7652f) | V1, V3, V7 |
| 321 | M | Back button leaves the manager PIN box up; the refund is then made with no "hand over the cash" screen — **still there** (c18e7652f) | V2 |
| 322 | M | A drawer counted over or short shows on Home as "Rent and running costs" (over: listed as a cost, added to profit) — **still there** (c18e7652f) | V1, V4 |
| 323 | M | "Hand the drawer to" offers people of every branch, who cannot sign in on that till — **still there** (c18e7652f) | V5 |
| 324 | M G | Cancelled and collected app orders stay as live bags in Packing and Riders — **still there** (c18e7652f) | V6 |
| 325 | M G | Kitchen keeps an order cancelled after "Food is ready" as a live ticket — **still there** (c18e7652f) | V6 |
| 326 | M | A payout line listed twice, or on two statements, is booked twice — **still there** (c18e7652f) | V6 |
| 327 | M | Home "Net profit today" leaves out commission that the Profit page counts — **still there** (c18e7652f) | V6 |
| 328 | M | App profit ignores refunds; the refunded sum can never be settled — **still there** (c18e7652f) | V6 |
| 329 | M | A cashier alone can fully credit a finished app sale, no PIN, no reason — **still there** (c18e7652f) | V6 |
| 330 | G | An allergy on an app order is only small grey text — **still there** (c18e7652f) | V6 |
| 331 | G | An own-driver order with no address is accepted and never reaches the driver list — **still there** (c18e7652f) | V6 |
| 332 | L | Guest basket says a 7% fee "is added" when prices include it — **still there** (c18e7652f) | V5 |
| 369 | M L | Bills paid after the business day changes count as money one day and as sales the next — **still there** (c18e7652f) | V8 |
| 374 | G | A driver can press "I have left" or "Delivered" while the food is still cooking — **still there** (c18e7652f) | V11 |
| 375 | G | After "Could not deliver" the order looks new again; no sign it failed for driver or guest — **still there** (c18e7652f) | V11 |
| 383 | M | New from a correction: Day and X report print "Paid with money taken before / Deposit" twice (`features/payments/report-view.tsx` lines 71-74) | replay |
| 378 | M | Splitting a table by dish with service charge changes the total by 1 fils — **still there** (c18e7652f) | V10 |

## What confused a person who never saw the system (most common)

- Paid things still look unpaid: "Bills to pay", a car "Seated", an app order "Paid" after a full credit note.
- The same order lives in two or three places that do not finish each other (Delivery apps, Kitchen, Packing; bakery
  Advance orders and online "For later"), with different numbers.
- Pay screens and Paid bills name no guest, table, car plate or dishes.
- Fresh demos open with hundreds of "kitchen tickets are late" that nobody can clear. A buyer would think it is broken.
- Profit says "You are making money" with food cost 0.00 and does not say that no dish has a recipe.
- Charges and prices shows a 7% fee that is not applied until saved.
- A double press on open or close shift, or "Take it at the till" as host, ends in an error.

## Taps

Each venue section lists the five most frequent actions of each role with their taps.

## Other faults (annoying or looks)

Steps are in the venue section named.

| # | Fault | Where |
| --- | --- | --- |
| 333 | Double press on "Start the order" makes two car orders — **gone** (c18e7652f) | V1 |
| 335 | "Split by percent" reads 12.5 as 125 — **gone** (c18e7652f) | V1 |
| 336 | A refund is missing from the guest's order page and receipt — **still there** (c18e7652f) | V1 |
| 337 | Paid bills rows carry no order number, plate, name or dishes — **still there** (c18e7652f) | V1 |
| 338 | Excel dish import leaves every row out without saying how to get through — **gone** (c18e7652f) | V1 |
| 340 | A shift closes with unpaid bills and says nothing — **still there** (c18e7652f) | V2, V5 |
| 342 | Host is offered "Take it at the till" and is refused; cashier has no link to Reservations — **still there** (c18e7652f) | V3 |
| 343 | PIN host on a paired screen lands on an empty page — **still there** (c18e7652f) | V3 |
| 344 | A party over what tables seat sees every day struck out, no "call us" — **still there** (c18e7652f) | V3 |
| 345 | Within 24 h the guest's change button is gone with no reason (known 241 does not cover it) — **still there** (c18e7652f) | V3 |
| 346 | "N kitchen tickets are late" on Home can never be cleared — **still there** (c18e7652f) | V1, V2, V4, V7 |
| 347 | A double press on open or close shift ends in an error although it worked — **gone** (c18e7652f) | V1, V2, V4 |
| 348 | Double press on "Create 18 tables" makes 36 — **gone** (c18e7652f) | V5 |
| 349 | Open a free table and go back: it stays "Seated 0.00" — **still there** (c18e7652f) | V5 |
| 350 | Owner Home names one outlet over figures of all three — **gone** (c18e7652f) | V5 |
| 351 | Order page shows no cancellation or credit note for an app order — **still there** (c18e7652f) | V6 |
| 352 | Money > Payments lists no delivery-app money — **still there** (c18e7652f) | V6 |
| 353 | "Add an app" fails with no field marked — **still there** (c18e7652f) | V6 |
| 354 | Typing an app order offline only spins — **still there** (c18e7652f) | V6 |
| 355 | Cashier menu offers "VAT return", then refuses — **still there, changed** (c18e7652f) | V6 |
| 356 | Statement check titles read the wrong way round — **still there** (c18e7652f) | V6 |
| 357 | Small wording on app screens ("Menu of", cancelled amounts, order count) — **partly gone** (c18e7652f) | V6 |
| 358 | Handing out a cake sends a new "Start" ticket to the kitchen — **gone** (c18e7652f) | V7 |
| 359 | "Call off" cancels an order with a deposit on one tap, nothing says it is owed — **gone** (c18e7652f) | V7 |
| 360 | A cake order saved offline only spins; if refused later it is lost, cash already taken (M) — **still there** (c18e7652f) | V7 |
| 361 | Cashier has no button to Advance orders — **gone** (c18e7652f) | V7 |
| 362 | Unsold bread cannot be recorded as waste without a recipe — **gone** (c18e7652f) | V7 |
| 363 | Arabic Advance orders: time and date run together — **gone** (c18e7652f) | V7 |
| 364 | Counter item box shows Seat, Course and "Remove item" before the item is added — **still there** (c18e7652f) | V2 |
| 365 | Guest menu prints a sized price twice — **still there** (c18e7652f) | V2 |
| 366 | Profit says "making money" with food cost 0.00 and no recipes — **still there** (c18e7652f) | V2, V1 |
| 367 | Refund preview lists one payment method on three lines — **still there** (c18e7652f) | V2 |
| 368 | A different statement with the same day and paid total is refused as "already read" — **still there** (c18e7652f) | V6 |
| 370 | Double press makes two cloakroom tickets for one coat — **still there, changed** (c18e7652f) | V8 |
| 371 | Double press makes two valet cars with one plate — **gone** (fc271147) | V8 |
| 372 | "Ask a manager on their phone" from a venue server never reaches a manager away from the venue — **still there** (c18e7652f) | V9 |
| 373 | The double-spent gift card notice shows braces and no amount — text corrected in fc271147 (read, not replayed); the notice still names no amount | V9 |
| 376 | A driver signing in by e-mail lands on the office Home, not "My deliveries" — **still there** (c18e7652f) | V11 |
| 377 | "My deliveries" offers Till and Counter sale, which refuse the driver — **still there** (c18e7652f) | V11 |
| 379 | The app-order window and "With that?" hide every dish on a waiter's phone (extends known 108) — **still there** (c18e7652f) | V10 |
| 380 | Phone order header cuts off the order number — **still there** (c18e7652f) | V10 |
| 381 | A cancelled kitchen ticket still offers "Start" — **still there** (c18e7652f) | V10 |
| 382 | Bill numbers climb with every re-split — **still there** (c18e7652f) | V10 |

Numbers 334, 339 and 341 are not used.

## Venue 1: cafeteria (car orders, 40+ dishes)

Production build of claude/stage-5 (236fa0bc), demo venue plus 36 dishes imported through the screen, own staff, till (desk, English), waiter phone (Arabic), kitchen screen (desk, Arabic), guest phone (Arabic), owner (desk English, phone Arabic).

### Faults (each seen twice)

- **#302** (1) **Money. "Bills to pay" lists paid bills, and shows a part-paid bill's full total.**
   Steps: cashier, open shift. New sale, 2 shawarma, 2 karak, Take payment, 50.00, Handed over. Open Till.
   Expected: the bill is gone from "Bills to pay"; a part-paid one shows what is left.
   Happened: "#1 Counter AED 22.00" stays under "Bills to pay" (also #3, paid by cash and card). After AED 1.50 of 4.00, and after 9.50 of 28.93, the card still showed 4.00 and 28.93. Empty orders show as "AED 0.00" to pay. A cashier at a car window can ask for the money again.

- **#320** (2) **Money (books against bank). A card refund asks the manager's PIN twice, the second time after the money has left the terminal.**
   Steps: cashier, Paid bills, Refund a card bill, choose the dish, Why, Show what goes back, Give back, manager PIN, "Refund AED x on the card terminal", Done on the terminal: the PIN box opens again. Close it (manager walked off).
   Expected: one PIN, before the cashier is told to use the terminal; or the done step is kept and shown until recorded.
   Happened: nothing recorded, no reminder on the till, the bill or the shift. The dish is still refundable.

- **#322** (3) **Money figure. A drawer counted over is shown as a cost but added to profit.**
   Steps: close a shift with AED 8 more than expected. Owner, Home, and Money, Profit.
   Expected: a gain with its own name ("Till over 8.00"), or a minus sign on Home.
   Happened: Home: Sales 56.18, Ingredients 0, Wages 0, "Rent and running costs AED 7.93", "Net profit 64.11" (56.18 + 7.93). Profit page: "Other costs AED -7.93, -2% of sales".

- **#333** (4) **Annoying. Double press on "Start the order" makes two orders.**
   Steps: Tables, Curbside, type the plate, press "Start the order" twice quickly. Same with Drive-thru.
   Expected: one order. Happened: #2 and #3 (then #5 and #6) with the same plate; the empty ones stay on Tables and in Bills to pay until somebody cancels each with a reason.

- **#346** (5) **Annoying (alarm that cannot be cleared). Home says "1133 kitchen tickets are late"; the kitchen screen has none of them.**
   Steps: owner, Home, press the line. Only today's 4 tickets show.
   Expected: the count matches what the kitchen screen shows. Happened: every ticket never marked ready, back to 4 October, is counted for ever. A kitchen that works from printed slips will collect these. (The demo data also leaves them unfinished, which is a poor first sight.)

- **#335** (6) **Annoying. "Split by percent" swallows the decimal point.**
   Steps: a bill, Bill, By percent, type 12.5 in "Person 1 pays, %".
   Expected: 12.5, or a message. Happened: the field reads 125, "Person 2 pays the rest: 0%", Split greyed with no reason. 33.33 becomes 3333.

- **#347** (7) **Looks. Double press on "Open shift" or "Close shift" ends in an error message** ("A shift is already open", "This shift is already closed") although it worked.

- **#336** (8) **Looks / annoying. The guest's order page does not show a refund.** Refund one of two paid karak on an online order; the guest reloads "Your order": Total 4.00, Paid 4.00, receipt 4.00, no word of the 2.00 given back.

- **#337** (9) **Annoying. Paid bills cannot be told apart.** Each row has only invoice number, amount, time and method: no order number, car plate, name or dishes. To refund a guest who has no receipt the cashier must guess.

- **#338** (10) **Looks. The Excel import leaves every row out with only "Check allergens, pork and alcohol"** when rows go on a live menu and the file has no "Allergens checked" column. It does not say that such a column (or importing to "No menu") is the way through. The rule itself is right.

Not a new fault (already written as not done in ordering-faults.md), but it matters for this venue: a guest cannot choose "to my car" on their own phone; only staff can make a car order.

### What confused a newcomer
- Car orders hide in Settings, Order rules (two switches at the bottom); nothing on Tables says they exist.
- A car order's heading says "Takeaway"; reports count car and drive-thru as Takeaway, so the owner cannot see car sales.
- Quick cash buttons (25, 30, 50) take the money at once; there is no "are you sure" and no undo but a refund with a manager.
- A car waiting for food says "Seated".
- The profit page says "You are making money" with food cost 0.00 and does not say that no dish has a recipe.

### Taps (most frequent actions)
| Role | Action | Taps (plus typing) |
|---|---|---|
| Cashier | cash counter sale, n dishes | 4 + n (New sale, dishes, Take payment, note button, Handed over) |
| Cashier | card counter sale | 4 + n (… Take payment, Card, Approved) |
| Cashier | car order | 3 + n (Curbside, Start, dishes, Send), plate typed |
| Cashier | car order paid by card | 5 (Car is here, Bill, Take payment, Card, Approved) |
| Cashier | refund a card bill | 8 + two manager PINs (10 taps) |
| Waiter | sign in | name + 4 digits + Confirm = 6 |
| Waiter | car order | 3 + n |
| Waiter | cancel a sent dish | 4 + manager PIN (line, reason, made?, Cancel) |
| Cook | start a ticket; ready | 1; 1 |
| Cook | sign in | 6 |
| Owner | today's sales | 0 (Home) |
| Owner | a sales report for today | 2 to 3 |
| Owner | add a person | 5 + fields |
| Guest | order one drink to pick up | 4 + name and phone |

### The day compared by hand
Bills: 22.00 cash; 6.00 (1.00 cash + 5.00 card); 4.00 (1.50 cash + 2.50 card); 9.50 cash (9.57 less 0.07 rounding); 19.43 card + 5.00 tip. Refund 2.00 to card.
- Guests paid: 60.93 + 5.00 tip; less 2.00 = 58.93. Matches reports (total 58.93).
- Cash: 34.00. Shift 1: 500 + 24.50 - 20.00 pay-out = 504.50; counted 512.50, +8.00 shown right (I pretended to give 20 instead of 28 change). 312.50 to safe, 200 left; shift 2 took 9.50. Home drawers 509.50 = 200 + 9.50 + 300 (the demo's own open drawer). Right.
- Card: 5.00 + 2.50 + 19.43 + 5.00 tip - 2.00 = 29.93 in the books. My second refund of 0.50 was "done on the terminal" and not recorded (fault 2), so the bank would show 29.43.
- VAT: 2.82 on 56.18 net, agrees with the invoices less the credit note.
- Stock: not moved by today's sales: the new dishes have no recipes. Not checked further.
- Profit: Home 64.11 = 56.18 - (-7.93); see fault 3.
- Who sees what: cashier, waiter and cook are refused on profit, reports, people, payroll, guests, money shifts; the cook is refused on paid bills. The waiter can open the till, paid bills and the refund page (a refund still needs the manager). Right as far as tried.

### What worked
Double press took one payment, one send, one shift. A card answer pressed with the line down was sent when it returned. A waiter's dishes sent with the line down arrived once each. Server stopped mid-order: "No connection" shown, nothing lost, nothing doubled. Cancelled dish marked on the kitchen screen. Blind drawer count correct.

### Not tried
Drive-thru through to payment; delivery; printed receipts and kitchen slips; stock count, deliveries, recipes; bank settlement; VAT filing; day rollover with a shift left open overnight; real card terminal; a venue's own server; dropping Wi-Fi with the socket left half open; owner's Arabic phone beyond home, profit and reports.

## Venue 2: specialty café

Devices: owner desk; cashier till (desk, English + Arabic); waiter phone (Arabic); barista screen (English + Arabic); guest phone (table 3 QR, English + Arabic).

### Faults (most serious first)

#### #300 (V2-1) MONEY: double tap on "Take payment" or "Hold for later" makes two bills
Steps: till > Counter sale > Karak tea > double-tap "Take payment" (also with 80 ms and 200 ms between the taps). Same with "Hold for later". Then Till > Bills to pay.
Expected: one order, one ticket. Happened: two orders and two kitchen tickets (#8+#9, #10, #11, #16+#17); one is shown to pay, the twin stays open.
First seen with a real sale: 2 Latte + croissant made #4 (left open, AED 74) and #5 (paid). Barista makes it twice.

#### #301 (V2-2) MONEY: device offline, cash/card button gives no message and the payment is only held in memory
Steps: open a bill's payment screen, cut the device's network (browser offline), press "Exact amount" or "Take cash".
Expected: "No connection, not recorded". Happened: buttons grey out, no message at all. Reload or close before the line returns: nothing recorded
(order #7 still "AED 24.00 to pay" with the cash already in the drawer). Move to another page instead: booked later without anyone seeing.
Waiter's "Send" offline is silent in the same way (draft is kept over reload). The guest page does this well ("No connection. Nothing is confirmed...").

#### #321 (V2-3) MONEY (smaller): Back button while the manager PIN box is open on a refund
Steps: cashier > Paid bills > Refund > pick a line > "Give back" > device Back > manager enters PIN.
Expected: box closes, or the "given back" screen. Happened: box stays over Paid bills, refund is made (B1-CN-000003, AED 16.00), no "hand the guest the cash" screen.

#### #340 (V2-4) Annoying/money: a shift closes with unpaid bills and says nothing
Closed shift 92 with #4, #7 to #11 open (AED 138). No count, warning or question on the close screen.

#### #302 (V2-5) Annoying: a paid table order stays under "Bills to pay" with its full amount
Table 3 (#12), paid AED 63 (B1-000847) and one line refunded, one ticket not bumped: still listed "Table QR AED 63.00" on cashier and waiter; opening it says "Paid". Close to known #280.

#### #364-#367 (V2-6) Looks and annoying
- **#347** Double press "Close shift": shift closes, then red "This shift is already closed." under the success.
- **#364** Counter sale item box shows Seat and Course chips and a "Remove item" button for an item not yet added.
- **#365** Guest menu, Latte with sizes: prints "Small AED 20.00, Large AED 24.00" and then "AED 20.00" again.
- **#346** Fresh café demo: Home "Needs your attention: 844 kitchen tickets are late"; Best sellers and Slowest sellers are the same two dishes.
- **#366** Profit shows food cost AED 0.00 and "You are making money" while no dish has a recipe; nothing says the cost is missing.
- **#367** Refund preview lists one payment method as three lines ("Cash 10.00 / 0.50 / 13.50").

### Confusing for a newcomer
- Demo café has no tables; the waiter sees "No tables yet" until the owner finds Settings > Tables and floor plan.
- "Bills to pay" mixes held sales, unpaid counter twins and paid orders still in the kitchen.
- Buying 10 coffees in one sale gives no free one ("9 stamps make the 10th free"); the card then says "free now". Not judged a fault (rule not checked).

### Taps for the five most frequent actions (after sign-in)
- Cashier: plain item paid in cash 3; coffee with size+milk in cash 6; card sale 4; refund about 11 plus typing a reason; open shift 2 plus amount. Close shift 4 plus counting.
- Waiter: sign in 6; open table 1; add plain item 1 (size+milk 4); send 1; take to bill 1.
- Barista: start 1; ready 1; recall done 2; mark sold out 2; sign in 6.
- Owner: today's figures 0; profit 2; shift differences 2 (day report 3); change a price 3 plus typing; new dish with sizes about 8 plus typing.
- Guest: coffee with size+milk to kitchen 6; second item 2; call waiter 1; ask bill 1; rate 1.

### Hand-compared figures (AED), today
Invoices 456.00, credit notes 114.00, net 342.00 = sales 325.71 + VAT 16.29 (tax rows and ledger agree; 21.72 - 5.43).
First shift: float 300 + cash sales 140 (74+10+42+14) + gift card sold 50 + tip 5 - refunds 64 - pay-out 30 = 401; counted 399; shown "2.00 short". Day report 701 = 401 + the other open drawer's 300. Correct.
Cash ledger 424.00 = 399 + 25 (sale in the second shift). Card on the way to bank 241.00 = 21 + 220. Gift cards owed 50.00. Tips 5.00. Loyalty points owed 11.00. Pay-out 30.00 sits in 1260 "to be explained" (known #142).
Profit month: sales 863.80 = 301.90 today + 561.90 yesterday (later 887.61 after +23.81); other costs 13.00 = 2.00 short + 11.00 points.
Physically, beyond the books: AED 24 taken for order #7 while offline is nowhere (V2-2).
Stock: no recipes in this demo, so nothing was consumed; not checked.

### Who could see what
Waiter and barista: profit, shifts, people refused ("not allowed"); barista also till and paid bills refused, sees stock quantities. Waiter can open Till and Paid bills (Refund link shown; refund itself not tried as waiter). Cashier: profit, shifts, people, stock refused; refunds and pay-outs need a manager's PIN (correct).

### Held up
Double tap on Send (guest and waiter), card, Approve, gift card sale, gift card redeem, reward, Give back, Pay out: once each. Lost line on the guest phone: clear message, basket kept over reload. Split 1 of 3 + 1 of 2 + other amount; card pending over reload; gift card + cash refund went back to the card.

### Not tried
Car orders, connected card terminal, online payment, printing, split by item/seat, move/join tables, purchasing/recipes/stock counts, sold-out, venue server, phone-size till, owner on a phone, ordering in Arabic as guest (menu only viewed), stamp removal on refund, VAT return filing.

## Venue 3: fine dining

Played in the browser: owner (desk EN), cashier (desk EN), waiter (phone AR), cook (desk EN), host (desk EN), two guests (phone EN and AR).

### Faults (most serious first)

- **#310** (1) [money, guest harmed] Rest of a booking deposit is silently kept when the bill is smaller.
   Steps: guest books 4 on /book, pays deposit 400 online; host Change booking > 2 guests; Seat; waiter sends 1 Rose lemonade (42); cashier > Bills to pay > "Take AED 42.00 from the deposit".
   Expected: "give back AED 358" (or it goes back by itself), and the booking says so.
   Happened: "Paid". Pay screen only says "Then left to pay: AED 0.00". Booking turns "Gone" with "Deposit paid AED 400.00" and no action; guest page still "Deposit paid AED 400.00"; no notice. Only trace: anonymous "Deposit for a booking · AED 358.00" under Till > Deposits.
   Twice: also cash deposit 200, bill 42 -> 158 stays held.

- **#311** (2) [money, guest harmed] Booking deposits have no name on Till > Deposits.
   Steps: two guests pay deposits online; cashier opens Till > Deposits; press Give back.
   Expected: guest name, booking date and time. Happened: rows read "Deposit for a booking · AED 400.00, 2 Jan 9:58 PM · Online"; dialog shows only "Why?" and the amount. Wrong guest can easily be refunded.

- **#312** (3) [money] Tip can be added to a fully refunded bill.
   Steps: card payment; Paid bills > Refund > Everything (manager PIN, terminal); My shift > "Tips on card slips" still lists it > Add the tip.
   Expected: refunded bills not offered. Happened: "Tip added" on B1-000557 (5.00) and B1-000556 (20.00). Related to audit-7 item 4, whose fix covers only a given-back duplicate.

- **#313** (4) [money figures] Day report counts the same float once per shift.
   Steps: Till 1 open with 500, close, open again, close, open again (500 stays in the drawer); Money > Shifts and drawers > Day report.
   Expected: what the drawers hold (Till 1 500 + Huda 300 = 800, 270 in the safe). Happened: "Started with AED 1,800.00", "Should be in the drawer AED 2,078.00" (778+500+500+300). The books (account 1010 = 800.00) are right.

- **#314** (5) [money figures / annoying] Double tap on "Close shift" closes and reopens.
   Steps: My shift > Close shift > count > "I have counted" > tap "Close shift" twice, ~250 ms apart.
   Expected: shift closed. Happened: "Open shift" appears under the finger and the second tap opens a new shift (500 float) in the cashier's name. Twice (shift 92>93, 93>94).

- **#315** (6) [guest harmed] Tomorrow's booking can be seated tonight.
   Steps: /host?date=<tomorrow> > booking > Seat.
   Expected: refused or "this booking is for tomorrow". Happened: Seated at once, table occupied tonight, deposit moves onto tonight's order, no way to un-seat (only Finished / Change booking). Twice.

- **#316** (7) [guest harmed] Waiter presses Send with no network: nothing at all happens.
   Steps: waiter phone offline, add a dish, "Send" (إرسال), wait 8 s.
   Expected: "not sent, no connection". Happened: no message, no spinner, basket unchanged (3 tries). If the page stays open it is sent when the line returns; if the waiter reloads first, it is never sent and the basket must be sent again by hand. The no-connection line shows only after a reload.

- **#302** (8) [annoying] Paid orders are listed under "Bills to pay" with the full amount and no "Paid".
   Seen for a paid order ahead wanted tomorrow (522.00, also on tonight's floor under orders without table) and for Khalid's table after all three split bills were paid (503.00). Opening it says "Paid". Risk: asking the guest again.

- **#342** (9) [annoying] Host is offered "Take it at the till" and gets "You are not allowed to do this". The cashier, who may take it, has no link to Reservations on the till (only by typing /host). The opened deposit form has the name but an empty amount, though the due amount is known.

- **#343** (10) [annoying] PIN host on a paired screen lands on an empty "Hello Lina Host" page with only "Your first ten steps", not on Reservations. Twice.

- **#320** (11) [annoying] One card refund asks the manager's PIN twice (at "Give back" and again at "Done on the terminal"). Twice.

- **#344** (12) [annoying] Party of 5 or more: every day of the calendar is struck out with "Try another day", although "Largest party online" is 10 (4-seat tables that do not push together). Expected: "for a party this size, call us", and a warning in Booking rules. EN and AR.

- **#345** (13) [annoying] Within 24 h the guest's "change" button is simply gone (only Cancel), with no reason or phone line. This is the canMove case; known 241's fix did not cover it.

### Confusing for somebody new
- Pre-paid order for tomorrow sitting among tonight's tables.
- Waiter: course is "Immediately" for every dish; seat and course are set by two selects before each tap.
- Cancelling a held (never started) dessert needs a manager PIN.
- Home shows a till shortage as "Rent and running costs AED -8.00".
- Drawer hand-over list offers the chef and the host.

### Taps for the five most frequent actions
- Owner: today's figures 0; day report 3; booking rules 2 (Settings group, page); add screen 5+name; add person 4+fields.
- Cashier: cash exact 2 (bill, Exact); card 3 (bill, Card, Approved); split by seat 3 (Bill, By seat, Take payment); refund on card about 15 (Refund, reason, Everything, Show, Give back, PIN 5, Done, PIN 5 again); close shift 3 + counting + reason.
- Waiter: PIN sign-in 6; open table 1; dish 1 (with new seat and course 5: two selects of 2 each + dish); send 1; fire course 1.
- Cook: start ticket 1; item ready 1 each; sign-in 6; all-day list 1; sold out 2.
- Host: arrived 1 (from list); seat 2; walk-in 3 (Walk-in, guests, Seat now); new booking 5 + name, phone; move/change 3 + Save.
- Guest: book 5 + 2 fields (+ consent with allergy); pay deposit 3; order ahead 4 + 1 per dish; cancel 2; allergy change 2-3.

### Figures compared by hand (tonight, AED)
- Invoices 522+78+240+185+42+42 = 1,109; credit notes 240+185 = 425; net 684.00 = 651.43 + VAT 32.57. Home shows sales 651.43: matches.
- Guests paid: online 200+522+400 = 1,122; card 250+85 = 335 + tips added later 25; cash 200+78+100 = 378; deposit used 84. Day report matches each.
- Given back: card 325 (240+85), cash 100: matches.
- Drawer Till 1: 500+378-100 = 778, Z 778; counted 770, short 8: matches. Books 1010 = 800.00 = both drawers.
- Deposits held 200+200+400-84 = 716 = account 2300. Tips 35 = account 2400. Online clearing 1210 = 1,122.
- Profit today 643.43 = 651.43 - 8 (shortage). Ingredients 0: the demo dishes seem to have no recipes, so stock was NOT checked.
- Roles: host, waiter, kitchen refused on money, guests and till pages they should not see. Waiter can list all paid bills.

### Not tried
Stock and recipe cost; no-show, late cancel, venue cancel, refund-ahead (covered by audits 7 and gate); move or join tables; company invoice; QR pay; gift card; Arabic for till, host and owner screens (only waiter phone and guest in Arabic); host on a phone; day close of the business day; reminders and messages (no WhatsApp).
Double taps with no gap made two orders or walk-ins, but not at human speed, so they are not reported.

## Venue 4: bar (happy hour, tabs)

Played 2 January, 21:55-22:10 Dubai time: owner set-up (3 alcoholic drinks, menu section, 50% happy hour, alcohol licence, PINs, 3 screens), bar tabs, waiter table, guest QR order in Arabic and English (phone), bartender screen in Arabic, till payments, cancel, refund, pay-out, blind count and close.

### Faults

#### #317 (V4-1) Money: double press on "Open tab" opens two tabs with the same card hold (seen twice)
Steps: Till > Night > Bar tabs > New tab; name, amount 300, terminal code; double-press "Open tab".
Expected: one tab. Happened: two identical tabs, each "Held AED 300.00" with code A1234 (database: two rows 2 ms apart). Done twice (Sam, Alex).

#### #318 (V4-2) Money: the empty twin then tells staff to release the hold the real tab relies on (seen twice)
Steps: after V4-1, put drinks on one tab, open the other, "Close the empty tab".
Expected: nothing to do on the terminal. Happened: "On the card terminal: Release AED 300.00 (code A1234)". Following it leaves the real tab (still "Held AED 300.00") with nothing behind it. Seen for both pairs. Also the other way round: after the real tab is paid and its hold released, the twin still shows "Held".

#### #301 (V4-3) Money: cash pressed while the line is down is recorded later by itself, with no message (seen twice)
Steps: till payment screen; take the network away; press "Exact amount" (cash). Buttons grey out, no "no connection" text. Press "Till" and do something else. Bring the network back.
Expected: told at once that nothing was recorded, and nothing recorded later. Happened: the cash payment is written when the line returns (AED 87.50 at 22:05:15, and AED 38.00 earlier the same way) and the screen jumps from the Till back to "Paid". A cashier who meanwhile took another means, or gave up, has a drawer that expects money it does not hold.
Not tried: whether closing or reloading the tab drops it.

#### #319 (V4-4) Money: refund screen shows no prices (seen twice)
Steps: tab with drinks ordered in and after happy hour; pay; Till > Paid bills > Refund.
Expected: each line with its price. Happened: three rows "1 × Old fashioned" (AED 32.50, 32.50, 65.00) and three "1 × Draught beer", nothing to tell them apart; ticking the third Old fashioned gave back 65.00. The amount shows only after "Show what goes back".

#### #302 (V4-5) Guest harmed (low), annoying: fully paid bills stay under "Bills to pay" (seen twice)
Steps: pay a tab or table whose drinks the bartender has not marked served; open Till.
Expected: gone, or marked "Paid, to hand over". Happened: "#1 Sam AED 125.00" (card taken after walk-out), "#3 Alex AED 197.50" (cash), table 3 AED 200.00 (split, all paid), table 7 AED 42.00 (card) stay under "Bills to pay" / "حسابات بانتظار الدفع" with the full amount and no paid mark; also "Without a table" on Tables. Opening one says "Paid", so no second charge, but a guest can be asked to pay again. (Near #280, which is about refunded orders ahead.)

#### #346 (V4-6) Annoying: "734 kitchen tickets are late" on the owner's Home, which nobody can clear (seen twice)
Steps: demo bar, owner Home. The kitchen screen shows none of them (it shows 18 hours; Home counts every ticket never marked ready, back to October). Real venues: any ticket never pressed ready counts as late for ever. The demo looks broken to a buyer.

#### #347 (V4-7) Looks/annoying: double press answers with an error after succeeding (seen twice)
"A shift is already open." after opening a shift; "This shift is already closed." after closing it. Both succeeded.

### Confusing for a newcomer
- The first alcoholic drink is refused until a licence is recorded under Licences and safety > Licences and permits; the menu and happy hour can be set up fully without a word about it.
- Charges and prices shows a 7% municipality fee and an example bill containing it, but bills charge none until "Save charges" (VAT and charges report: fee 0.00). The page does not say "not applied yet".
- "Same again" on a tab repeats only the last tap (one Old fashioned), not the round of four drinks: each tap is its own round, and its own kitchen-screen ticket.
- Pay screen of a tab is headed "No table", not the guest's name; Paid bills shows only number, amount, time: no name, no table.
- The bartender's drinks show "#3", and drinks already served keep the word "In the kitchen".
- Home shows a till shortage as "Rent and running costs AED -5.00"; Profit shows food cost "AED -0.01, -0% of sales".

### Taps for the five most frequent actions (signed in, excluding typing)
- Cashier: add a drink to an open tab 2 (tab, drink); new tab with hold 2 + 3 fields; pay cash exact 2 (Pay, Exact amount); pay card 3 (Pay, Card, Approved); refund one line 12 (Till, Paid bills, Refund, tick, Show, Give back, PIN 4, Confirm) + reason.
- Waiter: open table 1; add item 1 (+1 ID check for the first alcohol); send 1; review basket 1; cancel a sent item 10 (Order, line, reason, made?, Cancel, PIN 4, Confirm).
- Bartender: start 1, ready 1 per ticket; served 1; sold out 2.
- Guest: add item 2 (item, Add); basket 1; send 1; ask for bill 1.
- Owner: today's sales 0; shift differences 2; a report 2; edit happy hour 4; close a shift seen 2.

### Compared by hand: all agree
- Bills: 197.50 + 125.00 + 38.00 + 87.50 + 74.50 + 42.00 = 564.50; refund 65.00; 499.50. Reports: 499.50 total, net 475.72, VAT 23.78.
- Cash: 65.75 + 131.75 + 38.00 + 87.50 = 323.00 - 65.00 = 258.00. Card: 125 + 74.50 + 42 = 241.50, tips 10.00.
- Drawer: 500 + 258 - 20 pay-out = 738.00 expected; counted 733.00; shown 5.00 short. Next shift offers 733.00.
- Happy hour: 22.50 / 32.50 / 125.00 before the end, 45 / 65 / 250 after; items ordered before kept their price.
- Alcohol report: 307.15 net, credit note -61.90: correct.
- Stock and food cost: not comparable, these drinks have no recipes (ingredients 0.00).
- Walk-out: invoiced, 125.00 taken as card against the hold, told "Take AED 125.00".
- Rights: waiter refused profit and reports; cashier refused reports, shifts, people; kitchen refused till, tables, VAT. Waiter can open Till and Paid bills (Refund buttons shown; not pressed as waiter).

### Not tried
Past midnight and business-day change (clock not moved), minimum spend, VIP tables, door and cover charge, cloakroom, valet, shisha, moving a tab to a table, hold more / let go / tab over its hold, card "Not sure", connected terminal, receipt printing, guest paying on the phone, Arabic for the owner, phone size for cashier and owner, stock count, bank reconciliation.

## Venue 5: hotel, three outlets

Build: claude/stage-5 236fa0bc, production build, played in the browser.

### Faults
- **#348** (H1) (annoying) [seen twice] Tables and floor plan: pressing "Create 18 tables" twice quickly creates 36 tables (numbers 1-12 and 19-30 in Hall, 13-18 and 31-36 Outside). Steps: owner, a branch with no tables, /floor, double-click "Create 18 tables". Expected 18. Got 36. Done twice (Lobby restaurant, Pool and beach).
- **#300** (H2) (MONEY, guest harmed) [seen twice] Counter sale: double-tap "Take payment" creates two orders. Steps: cashier, Till > Counter sale, add a dish, press "Take payment" twice quickly. Expected one bill. Got two identical orders (#2 and #3, again #4 and #5), two kitchen tickets; paying one leaves the twin in "Bills to pay". Food made twice and an unpaid bill left at closing. Done twice.
- **#302** (H3) (annoying) [seen twice] Till "Bills to pay" lists a bill already paid (room charge, food not yet served) with its amount and no "Paid" mark; only opening it says Paid. A cashier may ask for the money again.
- **#349** (H4) (annoying) [seen twice] Waiter: tapping a free table and going straight back leaves it "Seated, 0.00" and uses up an order number.
- **#332** (H5) (law/looks) [seen twice] Guest table-QR basket says "7% municipality fee is added · Prices include 5% VAT" although Charges are set to "Everything included" (nothing is added: button says "Send to the kitchen · AED 32.00", bill says "Municipality fee, already in the prices"). Steps: branch with 7% fee, "Everything included"; open /t/<table>, add a dish, open basket. Expected "included". Done on table 5, Lobby restaurant; text comes from guest order/charges.ts notices() which always uses charge.municipality_added / service_added.
- **#323** (H6) (money/control) [seen twice] Close shift > "Hand the drawer to" offers every person of all branches, including cooks and other outlets' staff. Steps: Lobby till, Lobby Cashier, Close shift, count 530, move 330 to safe, hand to "Roof Cashier", Close. Result: Lobby "Roof Cashier · Till 1 · Still open" (Money > Shifts), and Roof Cashier has no access to that till. Expected: only this branch's till users.
   Seen twice (English Lobby till; Arabic Rooftop till lists Pool and Lobby staff, including the Pool chef and the Lobby cook).
- **#350** (H7) (looks/confusing) [seen twice] Owner Home: heading says "Marsa Beach Hotel, Lobby restaurant" but the figures below start on "All branches" (AED 873.65 for three outlets under one outlet's name).

Observed once, NOT reproduced (do not treat as a fault): first room-charge refund (double press on "Give back", then manager PIN) gave the money back but the button kept spinning for 25 s with no "given back" message. Three later tries worked.

### Confusing for a newcomer
- Three outlets = three "branches"; nothing on Company and branches says "outlet". A new branch is not added to anyone's PIN list, and has no manager, so the first cancel/room charge/refund there is refused until someone adds a manager or the owner answers on their phone.
- "Hotel outlet" as a kind of place does not turn on "Inside a hotel"; the demo's Pool branch is a hotel outlet with that switch off and gets no fee.
- Charges page shows "7" in the fee box before anything is saved, so it looks in force; nothing is charged until Save (with up to two accountant questions). Bills opened before saving stay without the fee.
- The menu is shared: the new restaurant and rooftop sell Sunbed, Day pass and Cabana until someone edits each branch's menu.
- The hotel system is chosen per branch; the Lobby said "No hotel system is connected" though the Pool had one.
- Every room charge by a cashier needs a manager's PIN (the usual way to pay in a hotel).
- "Charge to a room" appears twice (link at top and button "Charge to room" in the list) until a hotel system is connected.
- Shift closes without any word about bills still unpaid (the twin orders stayed open).

### Taps for the five most frequent actions
Owner: see today's sales 0 (home); change branch 2; approve a request 2 (Approvals, Approve); sales by branch today 3 (Reports, report, Today); add a person 6 + typing.
Cashier: sign in 6 (name, 4 digits, Confirm); counter sale, one dish, exact cash 4 (New sale, dish, Take payment, Take cash); pay an open bill by card 3 (bill, Card, Approved); room charge 10 (bill, Charge to a room, box, Find, Charge, PIN 4 + Confirm) + typing; refund one line 5 + reason + PIN 5.
Waiter: sign in 6; one-dish order 3 (table, dish, Send); add to a table 3; cancel a sent item 6 + manager PIN 5; bill 2 (table, Bill).
Cook: sign in 6; start 1; ready 1; sold out 2-3 (not tried); recall not tried.
Guest: order one dish 4 (dish, Add, See your order, Send); ask for the bill 1; have an allergy 1 + choice; change language 1; rate 1.

### Hand comparison (2 Jan)
Lobby bills 185 + 100 + 270 = 555; given back 68+32+32+68+85 = 285; kept 270.00 = Invoices "Sales, after refunds" 270.00.
Lobby net 270/1.05/1.07 = 240.32, fee 16.82, VAT 12.86: equals reports. Rooftop 153/1.05 = 145.71 (no fee: order was opened before the fee was saved). Pool net 487.62 (seeded). Total net 873.65, fee 16.82, VAT 44.53, total 935.00 = payments report 935.00 (cash 460, room 425, card 50). "VAT on charges" row shows net 0.00 / VAT 0.84.
Drawer Lobby: 300 + 100 + 90 + 130 - 32 - 68 = 520; counted 530 (10 short change to guest): shown "AED 10.00 more than expected". Correct.
Room account: Lobby 195 - 78 - 32 - 85 = 0.00, hotel page shows 0.00. Rooftop 153 "Enter by hand".
Bank: card 50 only (practice terminal), not traced to a payout. Stock: demo dishes have no recipes, so no stock moved and ingredient cost is 0; not compared. Profit: sales + 10 drawer surplus, Home 883.65; no wages or rent entered.
Who sees what: till PIN lists are per branch; another branch's manager PIN is refused; Lobby manager (email sign-in) sees only Lobby reports, shifts, invoices, rooms; Rooftop till cannot open a Lobby bill by address. Only leak found: drawer hand-over list (H6).
Taps/twice handled well: open shift, send, approve, room charge, guest send, cash and card payment, offline cash (sent once on reconnect), card question survives reload.

### Not tried
Transfers between outlets, stock counts and recipes; sunbed/cabana booking and day passes; package meals (BB); a connected hotel system refusing a room; hotel account statement and hotel paying it; tips on card slip; shift left open past midnight (clock cannot be moved); printing; waiter on an iPhone; Arabic guest ordering beyond one screen; VAT return filing; payroll.

Second runs (2 Jan, later): H3 again with #6 (paid AED 270, card and cash) and #3 (paid AED 100) listed in "Bills to pay" after the kitchen marked the food ready, until served. H4 again on table 8: it also appears in the till's "Bills to pay" as "8 Table AED 0.00". H5 again on table 5 with a club sandwich. H7 seen on the desk (Lobby selected) and on the phone (Pool heading, all branches).

## Venue 6: cloud kitchen, apps only

`claude/stage-5` 236fa0bc, production build, demo "Box Kitchen" (http://localhost:4106). Played on one evening as owner, cashier/packer (till), cook (Arabic kitchen screen), and owner on an Arabic phone. Added: Talabat (typed in, 30% + 1.00 per order, menu +10%), Deliveroo (pretend app, 25%), second brand "Wing Society" with its own menu.

### Faults, money and guest first

- **#324** (1) [seen twice] **Cancelled and collected orders stay live in Packing and Riders** (money, food given away).
   Steps: Delivery apps > Type in an order > Food is ready > The app cancelled it > Yes, it was made. Open Sell > Packing, then Riders.
   Expected: the bag is gone or marked cancelled. Happened: a normal bag with "Close bag"; its number is under Riders "Being prepared". Orders already marked "Rider took it" stay there too.
- **#325** (2) [seen twice] **Kitchen keeps a cancelled order as a live ticket** (money, food).
   Steps: Accept an app order, "Food is ready" (on Delivery apps, without tapping the kitchen ticket), "The app cancelled it" > Yes. Open Kitchen.
   Expected: ticket gone or struck through. Happened: Deliveroo B806, credited in full, shows with "Start" and no mark. (Cancel before ready does mark the lines.)
   Related: orders marked ready or collected on Delivery apps remain unstarted on the Kitchen screen, so the two screens disagree.
- **#326** (3) [seen twice] **Duplicated statement line is booked** (money).
   Steps: statement CSV with the same order row twice > Payouts > Read a statement > map > Import > Enter into the books.
   Expected: "listed twice", not booked twice. Happened: reported as "Commission above the contract 57.80" and "Order value differs 186.00"; booked in full; "Owed by delivery apps" went negative (-65.28); the drafted message to the app claims the duplicate commission 28.90 from them. Top figure "To claim AED -13.91" while the message says "In total AED 123.00".
- **#326** (4) [seen twice] **Same order paid on a second statement is booked again without warning** (money).
   Steps: after 3, read another file with only that order > Enter into the books.
   It is flagged "Order on a second statement" but "To claim AED 0.00"; entry is accepted; owed goes to -127.93. Expected: the amount held aside as owed back, or a confirmation.
- **#327** (5) [seen twice] **Home "Net profit today" leaves out commission** (money figure).
   Steps: Enter a statement into the books; compare Home with Money > Profit, Today.
   Home 198.72, "Fees AED 0.00"; profit page 137.39 (commission 61.33 + 5.00 drawer short). Before a statement is read neither counts commission, although the rate is known (a delivery-only kitchen sees profit = sales).
   Home also lists the drawer shortage as "Rent and running costs AED -5.00".
- **#328** (6) [seen twice] **Delivery apps > Profit ignores refunds** (money figure).
   Steps: Money > Invoices > an app invoice > Refund one line (18.09). Open Delivery apps > Profit.
   Talabat "Sales without VAT" stays 178.81, "Left over" 115.48 (should be about 161.58 / 98.25).
   The 18.09 also stays in "Bills not yet matched to a payment" and in "Owed by delivery apps"; no screen settles it.
- **#329** (7) [seen twice] **Cashier alone can wipe a finished app sale** (money control).
   Steps: as cashier, "Food is ready" > "The app cancelled it" > "Yes, it was made". Full credit note, no manager PIN, no reason. The same on an order not yet ready asks for a manager PIN.
- **#351** (8) [seen twice] **Order page does not show the cancellation or refund** (money, annoying).
   Orders > Talabat T1003 after 7: "Paid, invoice B1-001043, AED 49.50", status "Paid"; no cancellation, credit note or reason. The delivery screen says "Cancelled AED 0.00". (The invoice window does show the credit note.)
- **#352** (9) [seen twice] **Payments page lists no delivery-app money** (money, annoying).
   Money > Payments, today, "Paid by: Delivery app" or "Every way": "No payments in these days", after more than AED 200 of app sales. The refund window says "what was paid is listed under Money, Payments".
- **#330** (10) [seen twice] **Allergy from an app order is just a grey note** (guest harmed).
    Steps: Type in an order with note "peanut allergy". The typing window has no allergy choice; the kitchen shows "Talabat T1002 · No onion, peanut allergy" in small plain text after the order number, nothing red, nothing to accept.
- **#331** (11) [seen twice] **Own-driver order without an address silently disappears** (guest harmed: food never leaves).
    Steps: tick "Our own driver delivers it", leave Address and Phone empty, Send (accepted), Food is ready. Drivers > Deliveries does not list it. Expected: address required, or listed as "no address".
    Related: an app-paid own-driver order shows "To collect: AED 9.00" until the food is ready, then "Already paid".
- **#353** (12) [seen twice] **Add an app fails with no field marked** (annoying).
    Setup > Add an app > "We sell to the app…" > leave App company name empty > Save: only a toast "Some fields need attention.", nothing highlighted.
- **#354** (13) [seen twice] **Typing an order with no connection only spins** (annoying).
    Go offline, Send to kitchen: endless spinner, no "no connection" words; it is sent when the line returns. A cashier may close and assume it went.
- **#355** (14) [seen twice] Cashier's menu shows "VAT return", which answers "That did not work. You are not allowed to do this." (annoying)
- **#356** (15) [seen twice] Statement check titles are wrong way round (looks): "Paid less than the lines add up to" where the statement is higher than expected (30.70 vs 40.70); "Charged for a cancelled order" where the app paid us 33.91.
- **#357** (16) [seen twice] Looks: "Log a complaint" labels the app chooser "Menu of". Double-tapping "Rider took it" gives "Somebody already answered this order". A cancelled, never-invoiced order shows "Cancelled AED 60.00", an invoiced one "AED 0.00". Home counts "6 orders" including cancelled ones.
- **#368** (17) [seen twice] A statement with other orders but the same day and the same paid total as an earlier one is refused as "This statement was already read" (annoying).

Held up: double "Send to kitchen" made one order; same statement file refused; sold out by the cook blocked the dish in the typing window at once; app prices and rounding; commission on the price before own discount; blind drawer count and shortage entry; brand split on the profit page (42.64 + 118.94 = 161.58); cashier cannot open payouts, app profit or setup; cook cannot open money pages; Arabic phone pages right-to-left without sideways scroll.

Second runs (T1005, T1007, T1008, T1009) added more test orders and statements after the hand comparison below; its figures are from the first run.

### Newcomer confusion
- Three places hold the same order (Delivery apps, Kitchen, Packing) and finishing it in one does not finish it in the others.
- "Food is ready" is also the moment the sale is invoiced; nothing says so.
- "Was the food already made?" is asked even when the order is already "Ready".
- Refund ticks every line by default; a one-item refund means unticking the rest.
- Statement mapping asks 11 columns with no sample; "Refunds" versus a signed "Adjustments" column is a guess.
- The word "brand" lives under Company and branches, not under Menu or Delivery apps.

### Taps (excluding typing)
| Role | Action | Taps |
|---|---|---|
| Cashier | Type an app order, 2 dishes | 6 (open, app, number field, 2 dishes, send) |
| Cashier | Food is ready / Rider took it | 1 / 1 |
| Cashier | Pack a bag of 3 lines | 4 (3 ticks, Close bag) |
| Cashier | App cancelled, not ready | 2 + 5 manager PIN |
| Cashier | Close shift | 3 + one field per coin or note |
| Cook | Start a ticket; mark a line ready | 1; 1 |
| Cook | Accept a new app order; Later | 1; 1 |
| Cook | Sold out / back again | 2 (Sold out screen, dish); 1 |
| Owner | Read a statement and book it | 7 (tab, read, app, amount, file, import, book) |
| Owner | Refund one line of 3 | 7 (invoice, Refund, 2 unticks, reason, issue) |

### Hand comparison (2 January, AED)
- Guests paid through the apps: 93.00 + 94.75 + 35.25 + 9.00 = 232.00, less 18.09 refunded = 213.91 (plus 49.50 and 70.00 invoiced then fully credited). Net 203.72, VAT 10.19. Home sales and ledger 2200/4000/4010 agree.
- Commission in the books after the statement: 61.33 (28.90 + 32.43) = contract. T1005/T1006 not yet booked.
- Drawer: float 200.00, no cash sales, counted 195.00, short 5.00, booked to "Cash over or short". The demo's own "Till · Huda" shift stays open; nothing asked about it.
- Bank: 188.63 + 62.65 = 251.28 booked, as typed.
- Owed by delivery apps: should be 44.25 (T1005 + T1006); books show -83.68 (faults 3, 4, 6).
- Stock: the demo has no recipes, so sales moved no stock; food cost 0.00 everywhere. Not compared.
- Profit: Home 198.72, profit page 137.39 (fault 5); app profit ignores the refund (fault 6). Profit per dish: not checked.

### Not tried
Real driver journey (no driver added, "My deliveries", cash at the door, tracking link), guest pages (an app-only kitchen's guest is in the app), Busy/Closed store and menu push to an app, order left unanswered past the limit, courier companies, ads, Excel and print output, recipes and stock, venue server offline, desktop Arabic for the owner, phone layout for cashier and cook.

## Venue 7: bakery with pre-orders

### Faults, most serious first (M money, G guest harmed, A annoying, L looks)

- **#303** (1) M+G, seen twice. A cake deposit is not taken off when the cake is collected.
   Steps: cashier, /bakery > New order > Cupcake box (75.00), deposit 50 > Save > Collect and pay.
   Expected: the pay screen says "Deposit 50.00, still to pay 25.00".
   Happened: "AED 75.00 still to pay, of AED 75.00", no name, no deposit. Take cash 75 → paid; order "Collected"; the deposit stays under /pos/deposits, no warning. Guest paid 125.00. Seen on Hessa, Khalid, Aisha.
- **#304** (2) M+G, seen twice. The "Deposit" button on the pay screen offers every customer's deposit against any bill.
   Steps: on Hessa's bill press Deposit: list of all held deposits, each "Take AED x". Take Noura's.
   Expected: only this order's deposit (others at most after a search and a warning). Happened: accepted; Noura 500 → 425, Hessa's own 100 still held.
- **#305** (3) M+G, seen twice. A cake with a required size or choice can never be collected.
   Steps: owner, Menu > Sizes and extras: group "Cake size" (1 kg, 2 kg +150), attach to Celebration cake. /bakery > New order (no size is asked) > deposit > Collect and pay.
   Happened: "Cake size: too few options", every time, also for orders taken before (Noura, Mariam). Deposit stuck, 2 kg price cannot be charged. Expected: the order asks the same questions as the menu.
- **#306** (4) M+G, seen twice. Online pick-up orders for a later day are not in the bakery's To make list or Advance orders.
   Steps: guest /order/<branch>?way=pickup > 2 kg cake > For later 5 Jan 15:00 > Place. Owner /bakery > To make > 5 Jan.
   Happened: "Nothing ordered for this day". The order shows only in Orders and as a dateless line in the till's "Bills to pay". Kitchen ticket is held until near the time. Expected: the baker sees it days ahead.
- **#307** (5) M, seen twice. A pre-order takes the end-of-day price of the moment it is placed.
   Steps: 22:00, guest orders Sourdough for 4 Jan 12:00: 19.60 (list price 28.00). Expected: price of the pick-up time.
- **#308** (6) M, seen twice. A deposit larger than the order is accepted without a question (500.00 on a 220.00 cake; 100.00 on 75.00). Expected: refuse or ask.
- **#309** (7) M (figures), seen twice. Money > Payments "Total" counts a used deposit twice.
   Steps: note total (831.63). Collect an order, Take her 40.00 deposit + card 35.00. Total 906.63 (+75.00, new money 35.00). Day report "Money taken" also has "Deposit (n)". Expected: +35.00.
- **#358** (8) A (waste), seen twice. Handing out a cake sends a new "Start" ticket to the kitchen screen, even after "It is made". Seen for Hessa, Khalid, Rana2: a baker may bake it again (stock would leave then too).
- **#359** (9) A/M, seen twice. "Call off" cancels an order with a deposit on one tap: no question, no undo, no reason. The order moves to Finished; nothing at closing or in the bell says 50.00 is still owed to the guest. Tried on Fatima and Rana.
   "Give the deposit back" there opens the list of all deposits, nothing preselected.
- **#360** (10) A/M, seen twice. With the line down, "Save order" only spins: no message, no offline banner (8 s). Closing the panel does not cancel: it is sent when the line returns (Rana2 appeared though the panel was closed), and if the server then refuses (cash deposit, shift closed meanwhile) the order is gone and nobody is told (Offline3), while the cash may already be in the drawer.
- **#361** (11) A, seen twice. A cashier on a paired till has no button to Advance orders: /pos/till, /pos, /pos/counter link to nothing of it (I had to type /bakery). Counter staff cannot take or hand out a cake order.
- **#362** (12) A, seen twice. A baker cannot record unsold bread or cakes: Record waste > a dish > "This dish has no recipe yet" (none of the demo bakery's dishes has one), so end-of-day leftovers are not written down or counted; Home shows ingredients 0.00 and profit = sales.
- **#320** (13) A, seen twice. Cashier giving back a card deposit needs the manager's PIN twice (Give back, then "Done on the terminal").
- **#363** (14) L, seen twice. Arabic Advance orders: date and time run together ("22:002027/01/02"). An English design note is shown right-to-left: "kg please, pink roses 2" (the number jumps to the end). Check on the printed To make list too (not printed).

### Confusing for a newcomer
- Two separate "orders for later": Advance orders (staff) and online pick-up "For later" (Orders page). Nothing links them.
- Three numbering series for the same cake: bakery "Order 5", till "#1", online "Order 5".
- The pay screen shows "No table", no customer name, no wanted day. "Bills to pay" lists a 5 January order like one due now.
- The counter header says "1 table is waiting" for online pre-orders; the bakery has no tables.
- A cake order takes no size, flavour or price of its own: only menu items and a free-text wish ("About AED 220").
- After "Collect and pay" is pressed by mistake, Edit and Call off vanish; they return only if someone cancels the bill at the till.
- Guest order page has no way to change or cancel the order.
- Demo data: Home and bell open with "724 kitchen tickets are late", repeated entries in the bell.

### Taps, five most frequent actions
- Cashier: cash sale of one item 4 (New sale, item, Take payment, Exact). Card sale 5. Weighed sale 6 plus grams. Collect a cake with deposit 5 (Collect, Deposit, Take, Card, Approved), after reaching /bakery by URL. New cake order about 11 fields and taps.
- Baker/kitchen: start 1, ready 1, record waste 5, see tomorrow's To make 2, mark cake made 1.
- Owner: today's figures 0, day report 3, new cake order about 11, give a deposit back 3 (+PIN for a cashier), call off 1.
- Guest online: about 9 to pre-order a cake.
- Waiter: no role in a counter bakery; not played.

### Hand comparison
- Paid on bills: Khalid 75.00 cash (and 50.00 deposit still held), Hessa 75.00 from Noura's deposit then refunded (back to Noura), weighed maamoul 333 g x 110/kg = 36.63 (cash 12.25 rounded + card 24.38), Aisha 40.00 deposit + 35.00 card, Rana2 75.00 card.
- At the first Home check: sales 111.63 incl. VAT → 106.31 ex VAT (screen 106.32). After Aisha: 186.63 → 177.74 (screen 177.75). VAT about 8.89 before Rana2's bill.
- Drawer (cashier, Till 1): 300 + 75 + 12.25 + 40 + 30 = 457.25, counted and accepted "Exactly right". Noura's 500.00 taken from the office went into Huda's open drawer. Day report: 600 + 87.25 + 720 = 1,407.25, correct.
- Bank/terminal (before Aisha and Rana2): card taken 100.00 + 24.38, given back 100.00.
- Deposits held at the end: Noura 500, Mariam 50, Khalid 50 (order already paid in full), Fatima 50 (called off), Rana 30 (called off) = 680.00.
- Deposits have no tax invoice until Settings > Charges is answered (known, by design).
- Stock and profit: no recipes, so nothing left stock and profit equals sales; not a real check.
- Cashier sees: Invoices (all), Advance orders by URL; money reports, profit, people refused. Worked as expected.

### Not tried
Refunding yesterday's or a split cash/card bill; design photo upload; editing a cake order after price change; paying online for a pre-order and "paid before kitchen starts"; guest Arabic cake (only sourdough); Arabic pay screen; printing (receipt, To make, labels); weigh page with Mixed baklava; guest losing the line; VAT return page; day close of Huda's drawer; venue server offline.

## Venue 8: bar night past midnight

Faults 369 to 371 (369 is money and law: VAT day).

Played as owner (desk, English), door person/manager (phone), cashier (desk till), waiter (phone, Arabic), bartender (screen,
Arabic), guest (valet phone page). Clock: the server's `Date` was shifted by a preload and the browsers' by Playwright, to
23:30, 00:20, 00:50 and 05:20 Dubai time; the database clock was not shifted, and nothing below depends on it. Jumps in
time make kitchen tickets and shisha sessions look very late; that is not reported.

### Faults

1. **#369 Money figures, VAT.** A night's money and its sales land on two different days. Seen twice (two bills in one night).
   Steps: open the till shift before midnight; leave a bar tab (AED 60) and a door cover (AED 100) unpaid; at 05:20 (after
   the closing hour) pay both in cash into that shift. Compare Money > Shifts and drawers > Day report for 2 Jan, the
   night's Profit tab, and Reports > Sales by day / By payment method.
   Expected: one night for both. Happened: day report 2 Jan counts the 160 as its cash (570) and the night's Profit tab counts
   it (net 1,608.58); Sales by day has it on 3 Jan (2 Jan net 1,456.20, 3 Jan 152.38, invoices dated 3 Jan 05:20), the payment
   method report puts the cash on 3 Jan, and Home at 05:20 shows last night's money as "Sales today". Card and cash of 2 Jan
   (1,229 + 570 - 100 deposit back + 10 tip, less the deposit counted twice = #309) do not agree with 2 Jan sales by 160.
2. **#370 Annoying.** Double press on "Give a ticket" in the cloakroom makes two tickets for one coat. Seen twice.
   Steps: Cloakroom > wristband 101, note > double press. Expected one ticket. Happened: tickets 1 and 2 (again 3 and 4).
3. **#371 Annoying.** Double press on "Take the car in" makes two cars with the same plate. Seen twice (D 12345, B 555).
   The twin stays "Parked" until somebody marks a car that does not exist as given back.

Also seen, same family as #316/#301 (not numbered again): a drink added to a bar tab while offline shows nothing at all
(6 s, no message); it arrives when the line returns. Twice. A bartender may tap again.

### Held up

Minimum spend refused the money until charged, and the top-up was added once on a double press; deposit used once; split of
deposit, card and cash with tip and change (AED 190) right; entry credit taken once on a double press and only once per
wristband; one wristband per guest; table booked once; shisha seats capped at the permit; shisha deposit returned once;
happy hour ended at 00:15 and what was ordered before kept its price; past the licence hour (00:45) "Same again" on a tab and
a waiter's held basket were both refused; tabs from last night were named on the shift close; blind counts exact.

### Confusing for a newcomer

- Door phone: to take a cover in cash the door person must open a shift of their own; nothing says so before the first guest.
- Two open shifts both offered the name "Till 1" (door phone and office), and the first field on Open shift is the drawer
  name, easy to mistake for the float (I typed 500 into it).
- A walk-out with a practice card hold just makes the tab vanish: no "taken AED 42" or "owes nothing".
- A pipe marked "shisha not added yet" does not stop or warn the payment of its table.
- The Day report button shows today; for last night you first set both date boxes.
- New dishes are not sellable until added to a published menu; the item page does not say so.
- Selling alcohol is refused until a licence is recorded, which setting up drinks and happy hour never mentions.

### Taps (signed in, without typing)

| Role | Action | Taps |
|---|---|---|
| Door | let one guest in with cover and wristband | 3 (ID list 2, Let in 1) + number |
| Door | take the cover by card | 3 (Take payment, Card, Approved) |
| Door | valet in; cloakroom ticket | 1; 1 + fields |
| Door | start shisha | 3 + 3 fields (Start, age box, Start) |
| Bartender/door | new tab with practice hold | 2 + 2 fields |
| Bartender/door | add a drink to a tab | 1 (first alcohol +1 ID) |
| Waiter | open table, add, send | 3 |
| Cashier | cash exact | 2 (bill, Exact amount) |
| Cashier | close shift | 3 + counting |
| Owner | last night's day report | 2 dates + 1 |

### Figures by hand (business day 2 Jan)

Card: 200 cover + 400 deposit + 500 + 45 + 42 + 42 = 1,229. Cash: 300 + 10 tip + 60 + 100 = 470 (till) + 100 shisha deposit in
and out (door). Till counted 470.00 "Exactly right"; door 200.00 exactly right. Invoices of the night 1,689.00 (1,529 dated
before 05:00, 160 after) = card and cash less tip and the pipe deposit. VAT 2 Jan 72.80 = 1,529 x 5/105; 3 Jan 7.62 = the 160.
Stock: drinks have no recipes, not compared.

### Not tried

Real card-terminal holds (practice hold used; typed codes were covered by V4 and known 26), online tickets, comps and drink
tokens, bottle packages, kept bottles, lost property, guest table QR past midnight (the licence hour was tried on staff
screens only), guest list and promoters at the door, two doors at once, Arabic for door and till, the venue's own server.

## Venue 9: restaurant with its own server, line cut mid-evening

Setup through the screens: cloud 4109, venue server 4209 behind a cuttable TCP proxy. Cashier desk (EN), waiter phone (AR), guest phones (EN, AR), owner on the cloud. Line cut twice; venue server restarted once while cut.

#### Faults
- **#372** (works not; a guest waits; seen 4 times) "Ask a manager on their phone" from a venue-server till never reaches a manager away from the venue, even with the line up.
 Steps: venue till (cashier) > Paid bills > Refund > Everything > Give back > "Ask a manager on their phone". Owner on the cloud (branch Marina) opens the notice, then /approvals.
 Expected: the request is there, or the button is not offered / says the manager must be on the venue's network. Happened: the cloud gets the notice "Maria Santos asks for your approval", /approvals says "Nothing is waiting"; the till shows "Waiting for a manager's answer..." (also with the line cut, without a word about the line). The requests are visible only to a phone signed in on the venue server itself (identity.approval_request is not synced, by design per docs/modules/identity.md:37).
- **#373** (looks) The notice after a double spend reads "Card ending {R9P8} was spent twice while offline and is below zero": braces shown, English and Arabic (locales guests "notice.overspent_card" uses {{code}}, the app uses {code}). It also names no amount and no bill (the amount, -180.00, is on the list behind it).

### For the lead to decide (documented in docs/modules/guests.md:40, not counted as a fault)
A 200.00 gift card was spent 190.00 at another branch on the cloud and 190.00 again on the cut-off venue. The venue till shows "Left on it: AED 200.00" with no warning that it cannot be checked now. After reconnect: balance -180.00, owner told.

### What held
Restart of the venue server while cut: tills and staff stayed signed in. Guests' table and pick-up pages say orders cannot be taken from phones. Cash sale, table bill with change, cash refund with manager PIN, sold-out, shift close with blind count (and warning for 2 open tabs) and a new shift all worked offline. After reconnect: the waiter disabled in the cloud was signed out and gone from the name list; the new Karak price (15.00) and sold-out state agreed on both sides.

### Figures after reconnect (Marina)
Both sides: 1637 invoices 398,490.00 total; payments since the start card 290,631.25, cash 107,768.75, gift card 190.00 (all history included); 1 credit note 60.00; 41,846 stock movements; shifts: one closed 500.00 float, counted and expected 1,324.00, one open with 1,324.00. Cloud and venue ledgers each balance (debit = credit); their totals differ because the cloud holds all branches and companies. VAT was not compared separately.

### Not tried
Online bookings during the cut (known 272), paying online, real kitchen screen during the cut, card terminal, printing, loyalty points on both sides, venue menu-price change, a long outage over a business-day change.

## Venue 11: online shop with own drivers, and the owner's first hour (fc271147)

### Faults
- **#374** (guest harmed) Delivered before it is cooked. Steps: guest orders delivery on /order/<branch>; Drivers > give to a driver; driver, My deliveries, card says "Still cooking" > "I have left" or "Delivered". Expected: refused, or asked "the kitchen has not finished, sure?". Happened: accepted at once; tracking page says "on the way" / "delivered", kitchen ticket stays unstarted, driver now "carrying" the cash, guest's order page still "Received". Seen twice (#3, #5).
- **#375** (guest harmed, annoying) After "Could not deliver" the driver's card looks like a new delivery ("Still cooking" / "Food is ready", "I have left"), with no word that it failed. The typed reason is not on the Drivers page either (only "Not delivered"; it goes out as a notification, read in code, not opened). Guest's order page does not change. Seen twice (#1, #4).
- **#376** (annoying) A driver who signs in with e-mail lands on the office Home ("Hello Driver Dan", "Your first ten steps") instead of My deliveries (known 169's fix does not list the driver: work-screen.ts). Seen twice.
- **#377** (annoying) My deliveries shows "Till" and "Counter sale" links to the driver; both answer "You are not allowed to do this". Seen twice.

Same family as known, not numbered: a wholly cancelled online order stays in "Bills to pay" with AED 0.00 (302).

### Confusing for a newcomer
- First hour: after "Take the sample menu" the guide still says Menu "Needed"; the till says "Nothing on the menu yet. Add items and a menu in the back office" without saying a draft waits to be published. The publish button sits under the 17-dish table.
- "Open shift" accepts an empty float as 0.00 without asking.
- "Take the cash" says "Open your shift first" even when your shift is open.
- The guest who has ordered cannot change or cancel, and the order page gives no phone number or tracking link (the link is copied by staff by hand).
- Under the area's smallest order the "Place the order" button stays active; the reason appears only after pressing.
- Hand-in of driver cash is on "Drivers and papers", not on "Deliveries" where the amount is shown.

### Taps (excluding typing)
- Owner first hour: sign-up 1 type of place + 1 emirate + create (6 fields); guide: Check VAT 1, These are right 1, Add a menu 1, Take the sample menu 1, publish 1; open shift 2; first sale 4 (section, dish, Take payment, Exact amount); close 2 + counting. About 16 taps from sign-up to closed shift. Arabic phone sign-up and guide: fine, no sideways scroll.
- Guest delivery order, 2 dishes: dish + Add (x2), See your order, Place = 6 + name, phone, address.
- Driver: I have left 1; Delivered 2; Could not deliver 2 + reason.
- Office: give to a driver 2; take the cash 3 + amount (on another tab).

### Figures by hand
Invoices 46.00 + 39.00 + 30.00 = 115.00 cash; one fee refunded 10.00; X report: float 300 + 115 - 10 = 405.00 expected. Physically 399.00, because 40.00 was handed in for 46.00 (on purpose): the shortage was announced "differs by AED -6.00" and will show at the blind count. Checkout VAT 2.19 on 46.00 and 1.43 on 30.00 correct. Delivery fee 10.00 and smallest order 20.00 applied; 18.00 refused. Double press on "Place the order" and "Confirm delivery" did it once; offline on the Arabic phone said clearly nothing was sent.

### Not tried
Online payment, areas by distance or drawn shape, ordering for later, change float for a driver, driver pay, photo as proof, courier companies, pick-up "ready" to the guest, refund of food on a delivery order, day report and VAT report for these orders, Arabic for the driver and office.


## Venue 10: table codes, splits, a waiter's rush, two kitchen stations (fc271147)

claude/stage-5 fc271147, demo restaurant "Palm Kitchen", port 4110. Charges set: fee 7%, service 10% (waiter orders), "VAT included, charges added". Stations: Grill, Bar.

### Faults
#378 (annoying; money in fils) Splitting a bill changes what the table pays by 1 fils. Table 1, menu 282.00, one bill 301.74. Bill > By item: Shakshuka+1/3 grill, Hummus+Water+1/3 grill, Lentil+1/3 grill, rest > Split: "Whole order 301.73" (82.38+78.82+80.97+59.56). Lentil+Water alone on bill 1: 301.75; Mixed Grill alone: 301.75; "One bill again": 301.74. Seen repeatedly. Expected: the shares add up to the bill the guest was shown.
#379 (works not; orders wait) On a waiter's phone the "New delivery app order" window takes 40% of the screen, its text is squeezed to one word a line and runs under "Accept"; with the "With that?" strip no dish can be seen or tapped until "Later". Seen twice (tables 1 and 7). Extends known 108 (payment and kitchen screens) to the phone order screen.
#380 (looks) Waiter phone, order screen header cuts the title to "1 · …" / "7 · …": order number hidden. Seen twice.
#381 (looks) A cancelled dish's kitchen ticket still offers "Start" when every line on it is cancelled. Seen twice (Flat White table 8, Fattoush table 12).
#382 (looks) Bill numbers climb with every re-split: the pay screen of one table reads "Bill 1, Bill 16, Bill 17, Bill 18". A guest or cashier looks for bills 2 to 4. Seen twice.

### Held
Five phones ordering at the same moment: one order, every line once, a double press sent once. A phone offline kept its basket and sent nothing by itself; it went once after reconnect. Each phone marks its own dishes "Yours". Bill requests from three phones (one double press) made one call per kind. Sold out while in a basket: refused, removed from the basket, nothing charged. Card waiting survived a reload; a part paid by card left the right rest; refund of two dishes of one share gave 47.07 with credit note (VAT 2.24) and asked for the terminal first; double presses on Take cash, Card, Approved took money once. Kitchen station filter survives reload; Start, Ready, Done > Bring back right; part-cancel marked "Cancelled".

### Newcomer confusion
- A table opened by a guest's code never gets the service charge, also for dishes the waiter adds (table 1: 282 > 301.74, no service line); a waiter-opened table does (table 10: 230 > 270.71). The setting "On which orders" does not say it means who opened the order.
- The guest's "sold out" message says "Something in your order just sold out" without naming the dish it has removed (seen once).
- "Open shift" shows the long "Tips on card slips" list first; the form is far below. "Till 1" is taken and the drawer field starts empty.
- Dishes whose station ("Kitchen") no station makes appear on the Grill screen.

### Taps (phone or till, signed in)
Waiter: new table 2 (table, Add/seat dialog); dish 1; dish with choices 3; send 1; bill 2; split by item 3 + 1 per dish; move table 5; cancel a sent dish 6; cancel order 5.
Cook: start 1; ready 1; bring back 2; sold out 2; station 1.
Guest: dish 2; send 2; ask bill 2. Cashier: exact cash 1; card 2; refund a share 5 + 1 per dish + reason.

### Hand figures
Table 1: menu 282, fee 19.74, total 301.74, VAT 14.37; after split 301.73; paid cash 78.75 (rounding -0.07) + tip 10, card 80.97, card 29.78 + cash 29.75 (-0.03), card 82.38 + tip 5; refund 47.07 (CN-000001). Table 10: 230 menu, service 21.90, fee 16.87, VAT 12.89, total 270.71; after one Mixed Grill cancelled 158.90, paid 159.00 cash (rounding +0.10). X report: card 198.13, cash 277.50 (267.50 + 10 tip), given back card 47.07, tips 15.00, float 500: matches by hand.

### Not tried
Course hold/fire, hand over to a colleague, discounts, refund of a cash share, whole-bill refund, Arabic for waiter and kitchen, shift close (Z), online payment from the table phone (off in this venue).


## Replay on stage-5 c18e7652f

### Counter, till, deposits

| # | Verdict | What happens now |
| --- | --- | --- |
| 300 | gone | 4 double presses (Take payment and Hold for later, 0 and 120 ms) made 4 bills, one each |
| 301 | still there | Offline "Exact amount": no message, buttons grey. Page closed before the line returns: bill still unpaid (twice). Improvement: if the page stays or is reloaded after the line returns, the payment is now recorded |
| 302 | part gone, part still there | Fully paid bills leave "Bills to pay"; a part-paid bill still shows its full total (19.00 with 15.00 left; 12.00 with 9.50 left) |
| 310 | gone | Till says "AED 358.00 of the deposit is left. Give it back" (also 158.00); Deposits says "The bill is paid: give this back"; guest page says "To be given back to you" |
| 311 | gone | Deposits rows and the give-back box name the guest, booking date and time |
| 312 | gone | Two fully refunded card bills are not offered under "Tips on card slips"; an unrefunded one is |
| 313 | gone | Three shifts on one drawer: "Started with 300.00", "Should be in the drawer 900.00" (see new fault below) |
| 314 | gone | Double press on "Close shift" at 0, 250, 400 ms opened no new shift |
| 315 | still there | /host?date=tomorrow > booking > Seat: seated tonight, table occupied, no question (3 bookings) |
| 316 | still there | Phone offline, "Send": no message, no spinner after 6 s; basket stays, nothing sent (2 tables) |
| 320 | still there | Card refund: PIN, "Done on the terminal", PIN again; closing it records nothing (2 lines) |
| 321 | still there | Cash refund: Back leaves the PIN box over Paid bills; PIN then refunds 18.00 with no "hand the cash" screen (2 bills) |
| 322 | still there | 8.00 over: Home shows "Rent and running costs AED 8.00" and adds it to net profit; Profit "Other costs -8.00" |
| 323 | still there | Pool till offers "Roof Cashier" and "Roof Cook" to hand the drawer to |
| 332 | still there | Guest basket: "7% municipality fee is added" beside "already in the prices" (2 loads) |
| 333 | gone | Double press on "Start the order" made one car order each time (3 plates) |
| 335 | gone | "By percent" keeps 12.5 and 33.33, rest 87.5 and 66.67 |
| 336 | still there | After a full refund the guest's order page still says "Paid AED 4.00" with the receipt (2 loads) |
| 337 | still there | Paid bills rows: number, amount, time, method only |
| 340 | still there | Shift closes with unpaid bills; no word (2 closes) |
| 342 | still there | Host is offered "Take it at the till" and gets "You are not allowed to do this" |
| 343 | still there | PIN host lands on the office Home "Hello Lina Host" (2 sign-ins) |
| 344 | still there | Party of 5, 8, 10: all days struck, "No table is free on this day... Try another day" |
| 345 | still there | Within 24 h with a deposit rule: no "Change time or guests", no reason or phone line (2 bookings) |
| 346 | still there | Home "1133 kitchen tickets are late" (cafeteria) |
| 347 | gone | Double presses on open and close shift showed no error |
| 348 | gone | Double press on "Create N tables" made 18 (hotel) and 11 (café), not double |
| 349 | still there | Free table opened then Back: "Seated 0.00" (2 tables) |
| 350 | gone | Home branch picker and heading both show Pool and beach |
| 364 | still there | Unadded Spanish latte box shows Seat, Course, "Remove item" |
| 365 | still there | Shop: "Small AED 26.00 Large AED 30.00" then "AED 26.00" again |
| 366 | still there | Profit says "You are making money" with food cost 0.00 and no note (cafeteria) |
| 367 | still there | Refund preview: Cash 5.50, Cash 0.50, Cash 10.00 on three lines |

### Bakery and bar

| # | Verdict | What happens now |
| --- | --- | --- |
| 303 | still there (changed) | Pay screen now shows "Deposit held: AED 40.00 / Take AED 40.00 from the deposit", but cash still asks the full 75.00; "Exact amount" pays 75.00 in full, order goes to Collected, deposit stays held, no warning. Twice (Hessa 40, Khalid 50). Taking the deposit first is correct. |
| 304 | gone | "Deposit" offers only this order's own; another's needs "Another booking's deposit" and the name typed. Two bills. |
| 305 | gone | New order asks the size; an order taken before the size existed says "Choose a size or option for every item", Edit offers it, then 370.00 / 220.00 charged. Mariam, Fatima. |
| 306 | gone | Online orders for 4 and 5 Jan appear in To make and under "Ordered by phone and online". |
| 307 | gone | Online order for a later day is priced 28.00 (398.00 with the cake). Small: after the first press the Total and button still read 389.60 while the line says 398.00. Twice. |
| 308 | gone | 500 and 100 on a 75.00 box refused: "The deposit is more than the order costs." |
| 309 | gone | Payments Total rose by exactly the new money (deposit 30 + card 45 = 75) and says used deposits are not counted again. Two orders. |
| 318 remark | done | Same terminal code on a second tab: "This code is already on the open tab of Sam. Is it really the same authorisation?" Once. |
| 319 | still there | Refund lines show no price (two bills). |
| 338 | gone | 35 rows onto a live menu without "Allergens checked" are accepted as "Waits for your check"; second file updates them. |
| 358 | gone | Four cakes handed out (one marked made first): no kitchen ticket. |
| 359 | gone | "Call off order 10? AED 30.00 was paid as deposit and is owed to Reem..." Two orders. |
| 360 | still there | Offline "Save order" spins 8 s, no message; closing the panel does not cancel, the order is saved when the line returns. Twice. The later-refusal case was not repeated. |
| 361 | gone | Demo Cashier on a paired till has "Advance orders" in the till menu and it opens. |
| 362 | gone | Waste of a cake and a loaf without recipe is saved (value AED 0.00). |
| 363 | gone | Arabic: date and time separate; "2 kg please, pink roses 2" reads in order. |
| 369 | still there | Bill paid 05:28 on 3 Jan into the 2 Jan shift: 2 Jan day report counts the cash (172.00 for three), Home counts the sale as today (3 Jan), Sales by day 2 Jan has only 86.00. |
| 370 | still there (changed) | Second press 100/150/250 ms later makes a blank extra ticket (3 of 3); at 0 ms one. |

### Apps, shop, splits

| # | Verdict | What happens now |
| --- | --- | --- |
| 324 | still there | Cancelled app orders (T1002-T1005) stay as bags in Packing and under Riders "Being prepared"; "Rider took it" orders too |
| 325 | still there | Orders cancelled after "Food is ready" (T1002-T1005) are live kitchen tickets with Start, no mark |
| 326 | still there | Statement with one order twice booked without saying (27.20 against 13.60), twice; same order on a second statement booked again, twice |
| 327 | still there | Home "Net profit today" 80.00 (Fees 0, running costs 0); Money profit, Today: 66.40 |
| 328 | still there | Two app invoices refunded in full: app Profit stays 80.00 sales, 50.80 left over |
| 329 | still there | Cashier cancels two ready orders "Yes, it was made": credit note, no PIN, no reason |
| 330 | still there | "peanut allergy" is a small plain line on the kitchen ticket; no allergy choice when typing |
| 331 | still there | Two own-driver orders with no address accepted; Drivers says "No order is waiting to be delivered" |
| 351 | still there | Order page of a cancelled, credited app order says Paid, no cancellation (two orders) |
| 352 | still there | Money > Payments today, every way and "Delivery app": none |
| 353 | still there | Toast "Some fields need attention", no field marked (twice) |
| 354 | still there | Offline: Send to kitchen only spins, no words (twice); sent when the line returns |
| 355 | still there, changed | "VAT return" is gone from the cashier's menu, but "Find a page: VAT" still offers it and it answers "not allowed" |
| 356 | still there | "Charged for a cancelled order" where the app paid us (two orders); "Paid less than the lines add up to" where it paid more (once here) |
| 357 | partly | Double "Rider took it" no longer shows an error (twice). "Menu of" label, "Cancelled AED 42.00" against "AED 0.00", cancelled orders counted in Home's orders: still there |
| 368 | still there | Another order, same day and paid total: "This statement was already read" (twice) |
| 372 | still there | Venue server till still offers "Ask a manager on their phone"; cloud /approvals "Nothing is waiting", till waits (twice) |
| 374 | still there | "I have left" accepted on two orders that are "Still cooking" |
| 375 | still there | After "Could not deliver" the driver card reads "Still cooking / I have left" again; reason not on Drivers; guest page unchanged (two orders) |
| 376 | still there | Driver signing in by e-mail lands on Home "Hello Dan Driver" (twice) |
| 377 | still there | My deliveries links Till and Counter sale; both "not allowed" |
| 378 | still there | Table bill 480.87 split by item into four reads 480.84 in total (twice); other splits add up |
| 379 | still there | Waiter phone: app-order window (and now a "Planned work" notice above it) leaves no dish visible |
| 380 | still there | Phone order header "7 · …" |
| 381 | still there | Cancelled tickets still offer Start (two dine-in, app order cancelled before ready) |
| 382 | still there | After re-splitting the bills are numbered 1, 5, 6 and then 1, 7 |
