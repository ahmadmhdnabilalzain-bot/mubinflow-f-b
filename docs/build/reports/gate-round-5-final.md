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

---

# Gate again on bc9198af: STOP

Gone: the card-plus-cash double payment; food money on "Bring back" is returned once. Still stopping: the three offer cases under a waiting card or link, and the 59.97 deposit.

### Gate n2: fix a6cee64 (code bc9198af), real screens, two till screens (one user, one drawer), fresh company, development mode
Offer in all: buy 1 latte, margherita 50% off. Card = typed terminal (Approved/Declined). VERDICT: STOP (3).
#### Replay of 270 (T3/T4: 2 margherita split in 2, one half waiting, Latte added and sent at till 2)
- Double card+cash: GONE. Split stays, offer stands still (bills 45 + 45 + 20).
- Declined: offer follows, split undone, one bill 87.50, paid cash, VAT 4.17 (B1-000004). Right to the fil.
- Approved: offer never comes; guest pays 45 + 45 + 20 = 110.00, not 87.50 (VAT 2.14+2.14+0.95). See STOP 2.
#### STOP 1 (new with this fix): 50% off without the latte, restaurant loses money
1. T5: 2 margherita + 1 latte, sent; bill 87.50 (discount 22.50). 2. Till 1: "1 of 3", Card (29.17 waiting).
3. Till 2: tap the latte > reason > "No, not started" > Cancel item. Accepted: bill 67.50, discount stays.
4. Till 1: Approved. 5. Take rest in cash (38.25). Invoice 67.42, discount 22.50, no latte. Should be 90.00.
Money taken freezes the offer for good. Declined instead: corrects itself to 90.00 (tried).
#### STOP 2 (new with this fix): guest overcharged 22.50, nothing says so
T6: 2 margherita. Till 1: "1 of 3", Card. Till 2: add Latte, Send. Till 1: Approved; pay the rest (80.00).
Invoice 110.00, discount 0. Offer price 87.50. Same with the split in the replay above.
Cause of 1 and 2: promotions.ts returns early on isWaitedFor, then hasPayments keeps it off for ever. Offers
need to be worked out when the payment is approved too, or the change refused while the card waits.
#### STOP 3 (same family as 270, online payment, not covered by the fix): guest pays twice
1. Practice online payments on. B1: 2 margherita, split evenly 2. Pay page of one half > Payment link > Make the link.
2. Phone opens the link > "Pay AED 45.00" (stays on the payment company page).
3. Till 2: add Latte, Send. Split silently undone; Bill shows 87.50, "Take payment", no warning.
4. Till: Exact amount, invoice 87.50. 5. Phone: Pay. Guest is told "Paid. Thank you."
Paid 132.50 for 87.50. Only trace: Payments in doubt "Money received, on no bill 45.00, Give it back".
Cause: moneyWaiting() counts card only, so promotions.ts resetSplit voids a check with an open online page.
#### Held while a card waits
By code: removing the latte under a waiting half of a split is refused (it would void that half). By API:
resplitting: unsplit, even and percent split refused "payment_in_progress"; latte cancelled under "1 of 2", then Declined: back to 90.00.
#### List
- Till 1's pay page still shows the waiting card after offers undo its bill on Decline; reload: "This no longer exists".
Not played: happy hour by clock, offer expiring, table/service charge change, QR table ordering, amount/item split
on screen, Arabic. By code only: offers recompute only on an order change; moving tables keeps the charges.

VERDICT: STOP (bc9198af; real screens, Chromium, fresh company, practice payments, own DB; no-show/late time reached by moving booking times in my DB)

STOP. After "Bring back", the deposit (AED 59.97) is not returned when the booking is then let go without a fee. Guest's money is kept.
Steps: 1. guest books 3, pays 99.99 online (33.33 a guest, fee 19.99 a guest). 2. Host > booking > No-show > "keep the fee" (40.02 back).
3. "Bring back" (fee credit note, 59.97 held again). 4. Cancel booking > "Our doing or excused: no fee".
Got: nothing sent back, no notice; guest page says "Kept from your deposit: AED 59.97" though no fee or income is booked (it sits in 2300).
Expected: 59.97 back to the card. Reproduced on screens:
- Pia (no food): staff cancel, excused. Gus (with food): the same; the 90.00 food came back, the 59.97 did not.
- Mona: brought back, moved to 5 Jan, guest cancels in time. Dialog promised "The AED 59.97 you paid comes back to you". Nothing did.
- Omar: second no-show, "Our doing or excused". 59.97 not returned.
- Jon (late cancel, bring back, move day, guest pays the 40.02 again, cancels): promised "AED 99.99 ... comes back", got 40.02 only.
Cause: payments/application/booking-money.ts settleBookingMoney: requestId stableId(reservation,'return',deposit) equals the first return's, so returnOnlineDeposit takes it as done.
By hand: Till > Deposits lists each as "Deposit for a booking · AED 59.97, Give back" (not pressed here), but nothing says it is needed.

Held (to the fil, ledger debits = credits 5,142.24):
- Bring back with food paid ahead: 90.00 returned once, fee credited once; pressed twice, answer lost, request dropped: once. Notice "take the order again" raised once each.
- Eaten (Fay): ordered at the table, deposit 59.97 + card 30.03 = invoice 90.00. In 99.99+90+30.03, back 40.02+90, net 90.00.
- No-show again "keep" (Nora, Ida with food): 59.97 kept once (VAT 2.86), 40.02 back once, food back once; nothing left on 2300 for them.
- Late cancel by staff with food, then bring back: 90.00 back once.

List (no money moved wrongly):
- After Bring back the guest page says "Deposit requested 99.99 / Pay deposit AED 40.02" and "Paid AED 0.00, wanted at 6:00 PM", with no way to order again online.
- Host dialog says "AED 0.00 was paid ahead ... it is sent back", and for the STOP cases "If not, all of it goes back" (untrue).
- Bring back pressed twice: works, then shows "This cannot be done with this booking now."
- Till "Without a table" still lists the cancelled, refunded order-aheads as "Ordered 90.00" (known).
Not played: Arabic, cancel with a started kitchen ticket, party size change after bring back, venue server. Scripts: scratchpad/gate/g2w.

---

# Third gate, e09a0a2: one stop left

Gone: both double payments, the three offer cases, the kept deposit. Left: the offer does not come back after a particular chain of declines (110.00 taken for an 87.50 bill).

## Gate n3: e09a0a2, real screens, two till screens + 390px phone, one user/drawer, fresh DB, dev mode, practice payments
VERDICT: STOP (1, narrow). Offer: buy 1 latte, margherita 50% off. No money lost or doubled anywhere.
### STOP 1: every payment declined, offer never comes, guest pays 110.00 instead of 87.50
1. T1: 2 margherita, sent; split evenly 2. 2. Till 1: one half, Card (45.00 waiting).
3. Till 2: add Latte, Send (split stays, right). 4. Till 2: pay the latte bill (20.00) by Card (waiting).
5. Till 1: Declined. Then Till 2: Declined. Nothing is waited for or paid: bills 45+45+20, discount 0.
6. Cash all three: invoiced 110.00, no offer, nothing says so. main applies the offer here, so this is new.
Cause: ordering/application/shared.ts partNotPaid returns when the declined check is the rest (`where rest = false`);
the part's decline had returned because the rest was still waiting. Small fix: drop that filter (keep the waiting check).
By code only: declining in the other order heals; so does any later order change.
### The three cases + original double pay (each approved and declined)
- Card+cash double pay (half waiting, Latte at till 2; both halves tried): GONE. Approved: 45+45+20 (agreed). Declined: 87.50.
- Unsplit 1 of 3 waiting, latte cancelled: GONE. Offer follows at once; approved and declined both invoice 90.00 (cash rounding aside).
- Unsplit 1 of 3 waiting, latte added: GONE. 87.50 both ways.
- Phone page on a half, Latte added: GONE. Split stays, phone pays its part, no doubt entry; Decline on the phone: offer follows.
### Edges that held
Two card halves both declined; card + phone half, card then phone declined; "Close their page"/Withdraw: offer follows (87.50).
Item split, part waiting, declined: 87.50. One half paid, other waiting then declined: offer stays off (agreed).
Unsplit, whole bill on card, Latte added (would fall under the waiting sum): Send refused with a clear message; nothing changes.
### List
- Unsplit bill with a phone page open (AED 90), Latte added: bill 87.50, phone pays 90, "Money received, on no bill 90.00,
  Give it back"; bill still open 87.50. Flagged, not lost; main does the same (offers apply there too, by code).
- After a decline that changes the split, Till 1's pay page can still show the old card wait until reloaded (seen once, unclear).
Not played: "Not sure", page expiry, happy hour, QR table ordering, amount/percent split, Arabic, two separate users/drawers.

## Release gate g3: e09a0a2, deposit and booking money on screens (2027-01-02, own copy try/g, fresh DB)
RESULT: no STOP. The round-5 deposit fault (59.97 kept after Bring back + excused cancel) is gone.
Set-up: Chromium, guest on phone, staff desktop, development mode, practice payments. Book 3: paid 99.99, fee 59.97. No-show time reached by moving the booking time in my own DB.

### Deposit case (all: ledger debits = credits, that booking's accounts net nil)
- Pia: No-show keep (40.02 back), Bring back, cancel excused: 59.97 back once. In 99.99, back 99.99.
- Mona: brought back, moved +3 days, guest cancels in time: 59.97 back once, food 90.00 back once.
- Omar: second no-show waived: 59.97 once.
- Jon: brought back, moved, paid 40.02 again, guest cancels (promised 99.99): in 140.01, back 40.02+40.02+59.97 = 140.01.
- Tri: three rounds of keep/Bring back, then excused: 40.02 + 59.97 = 99.99; 3 invoices, 3 credit notes.
- Lost answers (Lou: no-show, Bring back dropped, cancel; Vic: venue cancel; Eve: guest cancel + second tab): each once.
- Double presses (Dee: No-show choice, Bring back, cancel choice): each once.

### Booking check
- AR guest (مريم, 2): 66.66 + food 90.00 paid, venue cancels (double press): 66.66 and 90.00 back once; AR page says 90.00 sent back.
- EN (Vic): 99.99 + 90.00 in and back once.
- Food money on Bring back: 90.00 once (Mona, Omar, Lou, Dee, Eve).
- Kept and eaten (Ken): 90.00 ahead + 90.00 at table from the deposit; invoices 429 fils VAT each; 9.99 stays under Till > Deposits.
- Whole run: ledger 7,588.77 = 7,588.77; online in 1,826.58, back 1,636.59; difference 189.99 = Ken, exactly.

### List (no money lost or doubled; none new in e09a0a2's money path as far as seen)
- Guest page after cancel names only the food money, not the deposit sent back.
- After Ken's meal the 9.99 rest of the deposit waits in Till > Deposits; no notice seen.
- Host dialog: "AED 0.00 was paid ahead ... sent back"; "If not, all of it goes back" when only 59.97 is held.
- Bring back pressed twice: works, then shows "This cannot be done with this booking now."
- Lost answer on guest cancel: cancelled page with the old dialog and "No connection to the server" still over it.
- Till still lists cancelled, refunded order-aheads as "Ordered 90.00" (known).
Not compared with origin/main (nothing rose to STOP). Not played: refund refused/in doubt at the payment company,
manual "Give back" before a cancel, Arabic staff screens, venue server, cancel with a started kitchen ticket.
Scripts: scratch g3w. My API process is stopped.

---

# Last replay, 96962569: GO

The one case left: both cards declined (either order), the offer returns and the table pays 87.50 on one invoice. With one approved the offer stays off and 110.00 is taken, as agreed. waiting-money and deposits tests: 30 passed.
