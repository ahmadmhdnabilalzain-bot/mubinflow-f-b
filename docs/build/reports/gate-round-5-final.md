# Last gate for round 5: claude/round-5 at 2ba0c666

**STOP.** Two faults lose or double a guest's money:

1. **A guest pays twice** (270). With an offer "buy a latte, margherita 50% off": two margheritas split in two; one half waits on the card terminal at till 1; till 2 adds a latte and sends, which undoes the split and voids the waiting half; till 2 takes 87.50 in cash; "Approved" at till 1 then takes the 45.00 too. `ordering/application/shared.ts` `touched()`: `resetSplit` runs after `assertWaitingCovered`.
2. **A guest's money is kept** (267). Book and pay 99.99; No-show, keep the fee (40.02 back); Bring back; cancel as "our doing, no fee": the remaining 59.97 is not returned and nobody is told. `payments/application/booking-money.ts` `settleBookingMoney` reuses the first return's request id.

---

## Gate n: 270 and 271 on screens, two tills (2ba0c666, production web build, development mode, fresh DB)
Till 1 = cashier "amal", Till 2 = manager "bilal", typed card terminal. approval-figures.test.ts: 5/5 pass.

### 270: PARTLY
### STOP 1: guest pays twice (card waiting on a split bill + an offer)
1. Offer on: buy_get "buy 1 latte, margherita 50% off". Table T3: 2 margherita. Till 2: split evenly 2.
2. Till 1: pay page of one half (AED 45.00), Card (waiting).
3. Till 2: same table, tap Latte, Send. Accepted. The split is silently undone; the waiting half is voided.
4. Till 2: Bill shows one bill AED 87.50, "Take payment", NO waiting warning. Take payment, Exact amount: paid, B1 invoice 87.50.
5. Till 1: press Approved. Server answers 200, screen does not change; after reload "This no longer exists".
Result: guest paid 87.50 cash + 45.00 card for an 87.50 bill. Only trace: Payments in doubt "Money received, on no bill 45.00,
Give it back", with no order or table on it. Without an offer the same add keeps the split (control tried).
Cause seen: promotions.ts resetSplit voids unpaid split checks, and runs (watch) AFTER assertWaitingCovered in shared.ts touched().
### list (same cause, same fix; money is flagged, not lost): bill shrinks under a waiting card
Same offer. T1: 1 margherita 45.00, Till 1 Card (waiting). Till 2: add latte, Send. Accepted: bill 42.50 under 45.00 waiting.
Till 1 Approved: "Money received, on no bill AED 45.00", bill cannot be paid until Give it back (45.00) and 42.50 taken again.
Nothing lost if the cashier follows the screen (tried: given back, 42.50 cash, right).

### 270: what held (Till 2 while card waits, on screen unless noted)
Refused, naming Till 1: Free, cancel order, cancel item, item discount, price change, move one/all items, split (evenly).
By API: merge bills, unsplit, resplit, move into the split order, discount. Then Approved = invoice.
Paying twice (no offer): both tills Approved at once = one invoice; lost answer on Card = one waiting payment;
"Not sure" = both tills see doubt, no second take; Declined on Till 2 then cash = once.
Tip on a given-back payment: gone (not listed under Tips on card slips).
Give-back in shift report: gone for the till that gives back (Till 2 report: card given back 45.00).

### 271: GONE
Gift card 200.00, paid 45.00, expiry moved into the past in my DB, Paid bills > Refund > "Give back AED 45.00":
"card can be used again until 2 Jan 2028", balance 45.00; paid a 20.00 latte with it on screen.

### list
- Till 1's Z shows card taken including the 45.00 given back from Till 2, with no give-back there (matters if terminals differ).
- Paid bills: invoice 42.50 shows "Given back: AED 45.00" (the returned duplicate, not a refund of the invoice).
- Till B's pay page offers Approved/Declined on Till A's card.
Not played: guest QR/online page during a change, connected terminal, nightlife minimum spend, owner with no shift giving back, Arabic.

---

## Release gate c: code 2ba0c666, real screens, Chromium, fresh companies, own copy (try/c), 2027-01-02
RESULT: no STOP. Nothing seen that loses or doubles money or harms a guest.

### A) Rows (each tried once on screens)
39 GONE. Order line, price cleared, Save delivery: refused "Enter the price of each thing that arrived..." (0 receipts, stock 0).
   19.50 against ordered 18.50: asks "The price is not the ordered one", Save at this price: one receipt AED 19.50, +10 kg.
255 GONE for waste, order, delivery without order (server did it, answer lost). Three ways each:
   - close/leave, record the identical one later: asks "This was saved at ... is this another one?"; "Yes, save another one" books it.
   - press Save again: booked once; the next identical one books with no question.
   - reload, then identical: asks; Yes books it.
256 GONE. Plan 6.00, answer lost, change to 6.50 and plan (same form; form reopened; also time 18:00 -> 19:00): one waiting price per dish, 6.50.
259 GONE. Cash 100 for 60 + 5 tip, answer lost: "Paid, Change AED 35.00". Cash+card refund of 100, answer lost after
   "Done on the terminal": "Hand the guest AED 50.00 in cash", everything given back, terminal dialog closed. Same in Arabic.
260 GONE. X report and day report: Given back Card (2) AED 95.00, Cash (2) AED 70.00, equal to the two card refunds (50 + 45).

### B) Cashier walk, English and Arabic: identical, to the fil
Open 500; cash 20; 3 x latte 60 + tip 5 (answer lost); table 100 split half card, half cash; card "Not sure" 45 settled as charged;
deposit 30 cash, used on 40 + 10 cash; refunds 100 (card 50 + cash 50), 45 card, 20 cash; X report; blind close 605; day report.
- Drawer: 500 + 20 + 65 + 50 + 30 + 10 - 50 - 20 = 605.00 = counted, "Exactly right".
- Day report: Card (2) 95, Cash (5) 175, Deposit (1) 30; given back Card 95, Cash 70; tip 5; expected 605, difference 0.
- Trial balance: 1010 Dr 605.00; 1020 Cr 500.00; VAT 2200 Cr 4.76; tips 2400 Cr 5.00; drinks 4010 Cr 95.24; 605.00 = 605.00.
  Net sales 100.00 gross = 95.24 + 4.76. Card and deposit balances zero.
- Arabic extra: cash pay with the request dropped, then pressed again: one invoice (B1-000006), change 30.00, drawer 120.00.

### List (none loses or doubles money)
1. After a lost answer the red "No connection to the server" stays on the Paid / refund-done screen beside the correct result
   (also after a successful retry). Text only.
2. Shift 1 left 605.00 in the drawer; shift 2 opened with 100.00: movements show "Opening float -505.00". Label; I did not
   check where the ledger puts the 505.00.

### Not played
Cut "request dropped" for waste/order/delivery/price/refund; two devices; Arabic for rows 39, 255, 256; phone size for the till;
Z report as a printout (X report, close screen and day report seen).

---

## Release gate, guest/booking money: code 2ba0c666 (own copy, fresh company, Chromium, practice payments)
VERDICT: one STOP. Time limits were reached by moving booking times in my own database.

### STOP 1. After "Bring back", cancelling the booking does not return the deposit (new path of 267). Money lost to the guest.
Steps (reproduced twice, once with a single tap):
1. Guest books 3 people, pays deposit AED 99.99 online (rule: 33.33 a guest, fee 19.99 a guest).
2. After the booked time, host > booking > No-show > "keep the fee". Sent back 40.02, kept 59.97. Right.
3. Open it > "Bring back". Fee credited (CN), deposit held 59.97 again. Right.
4. Open it > Cancel booking > "Our doing or excused: no fee" (screen: "If not, all of it goes back").
Happened: booking cancelled, NOTHING sent back, no notice. Guest page: "Kept from your deposit: AED 59.97" (false: no fee, no income booked; it sits in 2300).
Expected: 59.97 refunded to the card.
Cause (read after reproducing): apps/api/src/modules/payments/application/booking-money.ts settleBookingMoney: requestId = stableId(reservationId,'return',deposit.id) is the same as for the first return at step 2, so it is taken as done and returns true.
Same code path, not played: brought back, moved to a later day, cancelled in time (host or guest).
Workaround: Till > Deposits > "Give back" AED 59.97 works (tried), but nothing says it is needed.

### Verdicts
- 257 gone. Venue cancel (EN with answer lost; AR with request dropped), cannot-serve (answer lost + second screen), guest in-time cancel with food (answer lost + second page): each 90.00 sent back by itself, once; deposit 99.99 once; guest page "AED 90.00 was sent back"; AR too.
- 258 gone. Held food back on the shelf on venue cancel, guest cancel, cannot-serve (level 10,000 g again; cost of sales reversed).
- 263 gone. Started ticket shows "Cancelled" on the kitchen screen; 400 g booked as waste (4.80), money back once.
- 267 partly. Fee is credited and back on the deposit; see STOP 1.
- 268 gone. Dialog promised 99.99 + 90.00, confirmed 5 s after the limit: refused, new figures shown (59.97 kept, 40.02 back, food not refunded), second confirm did exactly that.
- 269 gone. No-show before the time refused (today 22 min ahead, and tomorrow); nothing moved. The dialog shows no error (that is 277).

### Walks and figures
- EN book+order+pay+venue cancel: 99.99 + 90.00 in, 99.99 + 90.00 back; invoice 90.00 (VAT 4.29) + credit note 90.00; 2300, 1240, 2200, 4000 net nil for it. AR (مريم): the same to the fil.
- Kept and eaten (2 guests): deposit 66.66 and food ahead 90.00 online; Start/Ready, Seat, 90.00 more at the table = deposit 66.66 + cash 23.25 (rounding 0.09 in 6910). Invoice 89.91, VAT 4.29.
- End: ledger debits = credits 4,478.19; 1210 366.60 = online in 1,396.59 - back 1,029.99.

### List (no money or guest harm found)
- A cancelled-and-refunded order-ahead stays on Tables as "Ordered" and in Till "Bills to pay" as AED 90.00 until opened; it opens as "Paid ... 2 x Margherita" with no cancelled mark. No way to charge it seen (Bill: "Paid, invoice").
- After "cannot serve" of everything, the guest page still shows "Paid AED 0.00, wanted at 6:00 PM" and "I am late / sooner".
- Host dialog says "AED 0.00 was paid ahead ... it is sent back" when nothing is left.
- Host cancel/no-show choice dialog is silent on a failed send or refusal (known 277).
- Guest page does not say the deposit went back after a cancellation (known small).
Not played: Arabic staff screens, a real payment company, venue server, phone-size staff screens.
