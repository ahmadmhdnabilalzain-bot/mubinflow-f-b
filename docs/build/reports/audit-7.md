# Audit 7: two tills on one bill, an evening with a venue server offline, cancellations, no-shows and gift cards

2 January 2027, `claude/round-5` at 1edabd45, production web build, server in development mode.

---

## Try T: two tills on one bill, and the till in Arabic (1edabd45, fresh company, own database)

### Money faults, most serious first

1. A bill can be changed or closed while a card payment on it is waiting at the terminal, and the payment can disappear.
   Steps: A: T2, 40.00 open, Take payment, Card (waiting). B (manager): same table, More, Discount, Free, Staff meal. Then Bill, "Close, nothing to pay".
   Result: invoice B1-000005 for 0.00. The 40.00 card payment stays `waiting` for good: not in "Payments in doubt", not in the till's count, pay page shows only "Paid".
   The guest may be charged 40.00 on the terminal and nothing asks anyone. With Free (lines kept) A's pay page also drops the Approved/Declined card.
   Expected: discount, cancel and close refused while a payment waits or is in doubt, as they are after cash ("Money was already taken").
   Where: ordering/application/state.ts (`fixesItsLines`, `hasPayments` read only paidFils); discounts.ts, orders.ts cancel, close free. Small to medium fix.
2. Same root, via cancel. A starts card 40.00; B cancels the 2 lattes (accepted); A taps Approved.
   Result: 40.00 "Money received, on no bill" on a 0.00 bill. With one 20.00 latte added back, the bill said "The whole bill is being paid right now"
   and could not be paid until the 40.00 was given back on the terminal (then 20.00 taken again). Money booked correctly afterwards.
3. Lost answer on cash hides the change. A: 80.00 bill, Cash received 100, Take cash, server gets it, answer dropped.
   Result: "Paid · AED 80.00" and "No connection to the server", no "change 20.00"; the receipt has no tendered or change either.
   pages/pos/pay/page.tsx (`take`, `Paid`). Small fix.
4. A tip can be added to a card payment that was already given back. After "Give it back" of the 40.00 (B1-000002), "Tips on card slips" still lists it;
   added AED 5.00, accepted, "Tip added". Also listed: the 40.00 still "on no bill". Expected: neither offered. Small fix.
5. That card give-back is in no shift report. It has no shift: Sara's Z shows card taken 80.00 and no card returned; only the day report shows "card (1) 40.00".
   The terminal total will not match the Z. Paid bills also shows "Returned 40.00" against the 20.00 invoice.
6. A deposit taken in drawer 1 was given back in cash from drawer 2 with no warning: X report "should be in the drawer -70.00" (80.00 - 20.00 - 130.00).

### Other

7. Refund screen, weighed item: "175 × Steak by weight" / "175 × ستيك بالوزن", no grams, stepper moves 1 g at a time. pages/pos/refund/page.tsx. Small.
8. Second till cancels a line the first has cancelled: "It was not sent yet. Remove it instead." Should say it is already cancelled. Text, small.
9. With live updates silenced (socket mocked), a refused payment (409, overpayment or already paid) leaves the old amount on screen; the bill is not re-read.
   The server refused every time. Small.
10. Arabic, 390: refund header cut to "…000006", losing "B1-". Bill printout breaks "Pro-forma" at the hyphen. Small.

### Arabic: what was clean
Direction RTL on every page played, no sideways scroll, amounts "103.50 د.إ" correct, shortage "-129.25" readable, dialogs and approval fully Arabic.
English seen was only data (menu "All", "Full fat", "Oat", "Regular", staff names, drawer "Till 1"). Receipt and bill are bilingual on purpose.

### Held up on two tills
Send at once: 3 lattes, 60.00. Cancel same line at once: once. Order discount 10% and 20% at once: one (20%), not stacked.
Cash "Exact" at once: one payment, the other "already paid". Stale till asking more than owed: refused. Asking less: taken as a part, rest shown.
Card waiting then cash on the other till: refused. Cancel or Free after part cash: refused. Split 2 and 3 at once: one consistent 3-way split.
Give it back at once: once. Send with lost answer: not doubled; dropped send kept, also over reload. Refund with lost answer, retried: once.

### Checked figures (AED), against database rows
Sara's drawer: cash bills 330.25 + tip 5.00 + deposit 150.00 = 485.25; less refund 56.00 = 429.25 (Z and screen). Counted 300.00, short 129.25.
Day report: cash 565.25, cash back 76.00, expected 489.25 = 429.25 + 60.00. Change 150 - 103.50 - 5.00 tip = 41.50.
Split 80.00 three ways: 26.67 + 26.67 + 26.66. 207.00 in two: 103.50 + 103.50. Deposit 150.00 - 20.00 = 130.00, then returned.

### Not played
Connected terminal, QR/online, gift card, store credit, pass, room or house account, foreign cash, paper/receipt printer, venue server or offline sync,
waiter devices, move or join tables at once, two tills each cancelling one of several, Arabic refund and split at 1280 (done at 390 only).
Screens: scratch  ; scripts in scratch 

---

## One day, 3 branches, Marina on its own venue server (code 1edabd45)

### Money and records: held
No sale lost or doubled, no number collision, cloud and venue agree to the fil. No money fault reproduced.

### Faults, most serious first
1. SAFETY OF SERVICE (reservations). Online booking accepts bookings for a venue that is offline; the venue cannot see them.
   Steps: cut the venue; open cloud /book/<Marina>; book 22:30 today: "Your table is booked ... Table T1". Venue /host: "No bookings for this day".
   Staff booking in the cloud is refused at the same moment ("venue is not connected"), and QR ordering says it cannot take orders.
   Expected: say it is not confirmed yet, or refuse like the others. Not small (decision).
2. Same cause, overbooking. Cut; venue books 6 parties of 4 for 5 Jan 18:00 (all 6 tables); web books 4 for 18:00: "booked, Table T1".
   Reconnect: 7 bookings; web one shows "No table yet". Guest's confirmation named T1; I saw no alert for staff or owner beyond that line.
   With one venue booking only (same T1, same time) the web guest was moved to T2 after sync, though told T1. Not small.
   modules/reservations, sync.
3. Company-wide figures hide that a branch is offline. Cut; cloud, branch picker = Downtown, Home "All branches":
   "Sales today AED 220.00", "Net profit today AED 185.14", "The whole day is counted." No warning. Same on /money/profit.
   Marina's sales after the cut are missing: the company total was AED 390.00 after reconnect, not 220.00.
   The warning only shows when the last branch-scoped request was Marina's (apps/web/src/shared/api/client.ts noteCopy).
   Expected: "Marina not connected, figures up to <time>". No time of last records anywhere on these pages. Medium fix.
4. Venue server "All branches" means Marina only. Venue Home showed "All branches ... AED 345.00, 9 orders" while the cloud
   had AED 390.00, 10 orders (after reconnect). The picker also offers Downtown/Mall; their Invoices page then says
   "only works for its own branch". Expected: only Marina offered. Small.
5. "Changed in two places" is unreadable. Margherita set to 50 in the cloud, then 48 at the venue while cut. After reconnect
   48 counts (later) and the row reads "Margherita | 4800 | 5000": raw fils, no field name, no AED, not which side,
   and only "Checked" (no way to take the other). Same in Arabic. Small (labels, money format):
   pages/console/servers/clashed-changes.tsx. The venue server may change company-wide menu prices at all: check intended.
6. Small text: Settings > Venue servers says "Every branch runs in the cloud." while Marina shows "Office PC, Connected"
   (sync/en.json servers.intro).
Also seen, not checked further: venue X report lists "Given back: Cash (1)" only; the card refund of AED 20 made during the
shift (shift_id empty) shows in the Day report but not there.

### Played and correct
- Before: counter and table sales, split by item, card and cash, card refund, void, guest QR order.
- Cut (venue to cloud): venue banner EN+AR; cash/card sales, even split, void as waste, cash refund of a pre-cut sale,
  stock count (-450 g, AED 18.00), pay out 30.00, shift close 0.50 short, day report.
  Cloud refused sold-out, refund and staff booking with "Nothing was changed"; cloud banner on Marina pages EN+AR.
  Guest QR send refused honestly (EN+AR).
- Dropped answer after the server took the cash: one invoice, screen showed Paid. Dropped card request: nothing recorded, retry once.
  Dropped answer on shift close: closed once. Venue server restarted with a backlog; line flapped 5 and 10 times on reconnect.

### Checked figures (identical rows, by hash, cloud = venue, Marina)
- Before cut: 6 invoices AED 195.00, 1 credit note 20.00, 50 ledger lines, 20 stock movements.
- After the first reconnect: 11 invoices 410.00; 2 credit notes 65.00; 11 payments; 91 ledger lines 2,660.08 = 2,660.08.
  Day report same on both: card 147.50, cash 262.50, given back 20.00 card + 45.00 cash, paid out 30.00,
  expected 687.50, counted 687.00, short 0.50.
- End: 17 invoices 530.00, numbers B1-000001..000017, no gaps or repeats (Downtown B2-000001); 17 payments 530.00;
  refunds 65.00; ledger Marina sales 465.00 both sides; 127 lines 2,917.00 = 2,917.00; 47 stock movements; nothing left waiting.

### Not played
Clocks not shifted (ran about 20:00-20:25 Dubai, cuts of minutes, not four hours; no business-day boundary). The cut was a
proxy on the venue's cloud line. VAT was 0 (company not registered). Also not: real card terminal or online payment,
printing, deliveries/purchasing, transfers, kitchen screen, PIN devices or a second till, phone-size till, lost-server
takeover, move back to cloud, Mall sales. Arabic was only banners, guest pages and the conflict page, not a full Arabic sale.
Set-up (company, menu, tables, stock, booking rules) was done by API/fixtures; six bulk bookings in fault 2 by API.

---


---

## Try M: guest cancel, no-show, gift cards and points (code 1edabd45, own copy, practice payment company)
Booking rule used: deposit AED 33.33 a guest, kept AED 19.99 a guest, 24 h; order ahead free until 24 h; party of 3 = paid 99.99, kept 59.97, back 40.02.

### Faults, most serious first

1. MONEY. "Bring back" after a no-show keeps the fee and then promises it to the guest (reservations/payments; not small)
 Steps: guest pays 99.99 online. Host (/host) > booking > No-show > "keep the fee". Open it again > "Bring back". Open guest's page > Cancel booking > confirm.
 Happened: at No-show 40.02 is refunded and 59.97 invoiced. Bring back asks nothing; invoice stands, money stays kept. Guest page then says "Deposit requested AED 99.99 / Pay deposit AED 40.02"; cancel dialog says "The AED 59.97 you paid comes back to you". After confirming: nothing refunded, no credit note, no bell; page says "Kept from your deposit: AED 59.97". Staff card says "Deposit paid AED 59.97".
 Guest who turns up after all (Bring back > Seat, 2 dishes): pay screen AED 90.00, no deposit offered. Guest pays 59.97 + 90.00.
 Expected: Bring back gives the fee back to the deposit (credit note), or says plainly it stays and never promises it.
 Remedy that does work but nothing points to it: Money > Invoices > fee invoice > Refund; then the pay screen offers "Deposit held AED 59.97" (tried). The till's Paid bills search does not find fee invoices (B1-000006).
 Files: reservations/application/booking.ts (restore), public.ts cancellation(), payments/application/booking-money.ts.

2. MONEY. Guest promised all back, confirms after the limit, fee is kept (reservations; smallish)
 Steps: booking starts tomorrow 20:00. At 19:59 open guest page > Cancel booking: "The AED 99.99 you paid comes back to you". Confirm at 20:00:03.
 Happened: 59.97 kept and invoiced, 40.02 back. No new question. A page left open longer does the same.
 Expected: refuse and show the new figures. File: pages/guest/booking/page.tsx, reservations/application/public.ts myCancel.

3. MONEY. Guest cancels in time with food paid ahead: "is sent back to you" is not true (same root as the known venue-cancel item; check the fix covers the guest's own cancel)
 Steps: pay 99.99, order ahead 92.00, cancel 2 days before. Dialog: "The AED 92.00 you paid for food and drinks is sent back to you".
 Happened: 99.99 refunded; 92.00 only credit note B1-CN-000001 and a line under Money > Payments "To give back". No bell, no task; booking marked ahead_refund done; account 1240 stays -92.00 until pressed. Still unsent 16 min later.

4. MONEY. No-show can be recorded before the booking time, even days ahead (reservations; small)
 Steps: booking 9 Jan 20:00, on 2 Jan: /host?date=2027-01-09 > No-show > keep the fee.
 Happened: accepted; 59.97 kept and invoiced, 40.02 refunded, table freed; no word that the time has not come. With fault 1 it cannot be cleanly undone.

5. MONEY. Refund of a sale paid by a gift card that has since expired goes onto the dead card (payments; warning is small)
 Steps: card with expiry, spend 45.00, let it expire (date moved in my database), /pos/sales > Refund > "Give back AED 45.00".
 Happened: "AED 45.00 given back"; card reads "Left on it: AED 0.00", so the guest got nothing. No warning. The till never says "expired", and "Sold lately" still shows "AED 200.00 left" with "Give back".

6. Host fee-choice dialog is silent when the send fails (small: show act.error in that dialog)
 Steps: No-show on a booking with a fee, drop the request, press "keep the fee": nothing at all happens. Answer lost instead: dialog stays, now reads "Paid: AED 59.97 ... AED 0.00 goes back", no message. reservation-dialog.tsx (error is rendered only in the main panel, line 209).

### Checked and right, to the fil
- Early cancel 99.99 back; late cancel 59.97 kept + 40.02 back (EN, AR); fee invoice VAT 2.86, net 57.11; ledger 1210/2300/2200/4040 agree; 2300 nil after each.
- Late cancel with order ahead: dialog (AR) said 92.00 not returned, 59.97 kept, 40.02 back; so it was.
- Lost answer / repeat on guest cancel and no-show: one refund, one invoice. Reservation report counts the brought-back party as seated.
- Gift card: sale with lost answer then pressed again = one 200.00 sale, code shown. Lost answer + reload on a 130.00 sale = one sale. Two tills, 135.00 each on a 200.00 card: one paid, other "There is not enough left on it" (its dialog still shows "Left on it: AED 200.00"). Part spend 45.00 with lost answer = once. Refund puts 135.00 back. Give back of 130.00 with lost answer, pressed again = once.
- Points: 90 earned; reward on two tills: one got it, other "Not enough points or stamps". Refunds: 205 = 90+205-90 = 115; then 0 after the second refund (lost answer included). 

### Small
- After cancelling, the guest page does not say what is sent back (40.02, 99.99); only "Kept from your deposit".

### Not played
Points expiry (ledger is append-only, no clock moved); cashback, stamps, passes, store credit; gift card bought online; a card refunded to the guest by a card terminal; partial refunds and tips; cash/till-paid deposits; minimum-spend and event-night rules; venue-side cancel; a venue server with sync; phone-size staff screens; Arabic on till screens.
