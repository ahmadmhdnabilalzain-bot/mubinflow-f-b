# Release gate for round 5: the cashier and guest walks (43096ba0)

---

## Release-gate walk, code 43096ba0 (2027-01-02, fresh company, real screens, Chromium)
VERDICT: not ready. Walk 2 fails (fault 1). Walk 1 figures are correct to the fil.
Paths are under the working copy. "Cut" = request dropped, or done by the server with the answer lost.

### Money and safety (all reproduced)
1. Order-ahead money is NOT sent back when the venue cancels or cannot serve. Module reservations/payments. Not a small fix.
   Steps: guest books, orders ahead, pays online (AED 66 / 44). Host: Cancel booking > "Our doing or excused". Or: "We cannot serve these: send the money back".
   Happened: credit note made, no refund. The money waits in Money > Payments "To give back" until somebody presses "Give back". No notice to anyone; the host screen shows nothing.
   False words: cancel dialog "it is all sent back"; toast "The money is on its way back"; cannot-serve default message "Its money has been sent back".
   Guest page says only "This booking is cancelled." (nothing about money). Still unsent 35 s to several minutes later, until pressed (3 of 3 cases).
   Harm: guest stays charged. Files: payments/application/owed.ts (HANDED_OVER includes 'online'), owed-refunds.ts creditInvoice, reservations/application/ahead.ts refundAhead/cannotServe.
   reservations/order-ahead.test.ts "sends the money back by itself" counts credit notes only, so it passes.
   Pressing "Give back" works and pays once (drop/lose, and two screens at once).
2. Venue cancels after the food was started: ticket stays on the kitchen screen looking normal ("Wanted at 8:00 PM ... Ready"), also after reload, no "cancelled" mark.
   Only a manager notification "kitchen already started food for Layla". ordering/application/ahead.ts withdrawAheadOrder. Not small.
3. Cancelled before cooking (ticket held): stock is not returned. 3 x Hummus never made, 600 g chickpeas stay consumed (AED 7.20 stays in cost of sales). On hand 8.8 kg; should be 9.4 kg. stock. Not small.
4. Till, answer lost after the server did it: "Paid" shows without the money to hand over.
   Cash with tip (bill 51.25 + 5, 60 given): no "Change AED 3.75"; there is no button left to get it. pos/pay/page.tsx (change only set on success). Small.
   Cash+card refund, lost after "Done on the terminal": "Everything ... was given back", no "Hand the guest AED 24.75", terminal dialog stays open. Pressing Done again (PIN) shows it, no double refund; after reload it is gone.
5. Card refunds at the till are recorded with no shift: X/Z report shows Given back "Cash (2) 44.75" only; day report also shows "Card (1) 24.67". Card machine total will not match the Z. payments/application/refunds.ts give(). Small.
6. Known fault 105 is NOT in: card "Not sure", open Bill from the order: Bill 6 shows "Take payment", nothing says unsure. (The order screen behind, tables and till list do say it.) Small.
7. Guest with an older practice payment page still open (he ordered again) can pay both: 2 x AED 44. The second is held "Money received, on no bill" and "Give it back" refunds once, but the guest's page never mentions it.

### Lower
- "Money taken" in day/Z report lists Deposit 28.67 (a deposit used) beside the cash that already holds the 30.00 deposit: adds up to more than was taken. Label. Small.
- "I come 15 minutes sooner" is offered when food is wanted at the booked time and always fails: "Choose a time in the range shown" (no range shown). Small.
- Counter "Take payment", answer lost, press again: an empty AED 0.00 order #1 stays "Seated" on Tables and under Bills to pay. Small-medium.
- A tip can be added to a card payment whose sale was fully refunded (B1-000004, +5.00 accepted, booked).
- Tip chosen, card declined: the tip choice is silently cleared; the retry charged without it. Small.
- Card refund asks the manager PIN twice (before and after the terminal prompt).
- Till "Bills to pay" shows the whole table total (127.91) although 51.25 was already paid.

### Held under cuts (done once, nothing claimed falsely)
Open shift; send to kitchen; split by seat; card start (attempt reappears); cash pay (money once, see 4); deposit take and use; settle unsure (manager PIN); refunds; count; close shift; booking; order-ahead pay; practice "Pay".

### Checked figures (till, shift 1)
Splits: seat 51.34+27.33+49.33=128.00; evenly 28.67+28.67+28.66=86.00; item 44+20=64.00; amount 25+39=64.00.
Cash rounding to 0.25: 51.34 > 51.25; 24.66 > 24.75; 28.66 > 28.75; net rounding +0.09.
Deposit 30.00, used 28.67, left 1.33. Refunds: cash 20.00; cash 24.75 + card 24.67 = 49.42 (CN-000001/2).
Drawer: 500.00 + cash in 270.75 (incl. tip 5.00 and deposit 30.00) - 44.75 = 726.00; blind count 725.00 > "AED 1.00 short"; no expected figure shown before (report API 403 to cashier). 500 to safe, 225.00 left.
Day report: card 119.67 (4), cash 270.75 (8), tips 5.00: match my own sums.
Ledger at close: tills 225.00, card 95.00, deposits owed 1.33, tips 5.00, VAT 14.99, sales 299.68, over/short 1.00 dr, unmatched 0. Gross 384.09 - 69.42 = 314.67 = 299.68 + 14.99.
After walk 2 and all give-backs: online clearing 22.00 (Rami's kept food), unmatched 0, online refunds 66 + 44 + 44 + 20 once each, sales+VAT 336.67 = invoices - credit notes.

### Not played
Connected card terminal, real gateway, receipt printer, offline/venue server, two tills on one bill, gift cards/points, foreign cash, guest-side cancel with a refund rule, no-show, Arabic till screens (Arabic used for one guest booking and order-ahead only), a second company.
