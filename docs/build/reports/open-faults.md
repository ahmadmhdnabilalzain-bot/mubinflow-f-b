# Open faults, audits 1 to 6

Code: `claude/stage-5` as merged into `claude/audit` at a9840e52. Rank: **S** safety, privacy or security; **M** money or stock figures; **F** something does not work; **T** text and small things. **Nothing of rank S or M may be open, or untried, when the next release goes to `main`.**

A fault closes when it was tried on the running product and did not happen. "fix joined, not yet tried" is still counted here. `105` faults verified in earlier audits and `9` tried since are listed at the end by number only.

| Rank | S | M | F | T |
| --- | --- | --- | --- | --- |
| Open or not yet tried | 8 | 32 | 72 | 25 |

| # | Rank | Fault | Source | Owner | State | Test that proves it |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | S | Bookings and an order ahead are not linked: the booking's allergy does not reach the pre-ordered food, and what was paid does not count to the table minimum | a6 #1, booking #1 | venue-booking | open | - |
| 2 | S | Replacing a table's code does not end guest visits already started from the old card | a6 #2, cafeteria #2 | ordering-faults | open | - |
| 3 | S | A guest cannot see or correct the allergy given on their booking | a6 #10, booking #5 | venue-booking | open (fix on claude/venue-booking dff496e7, not in stage-5) | apps/api/src/modules/reservations/layout-booking.test.ts (on that branch) "lets the guest see and correct the allergy, and tells the staff at once" |
| 4 | S | Kitchen marks a part of a set meal (a latte) with another part's allergen | a5 guest #6, #11 | ordering-faults | check | - |
| 5 | S | Security suite: a secret column was missing from the checked list (stage-4) | a2 branch state | security | check (every-endpoint.test.ts changed since; not run) | - |
| 6 | S | Allergy declared after ordering never reaches kitchen or waiter, while the phone says it is recorded | a5 #1 | ordering-faults | fix joined, not yet tried | apps/api/src/modules/ordering/guest-allergy.test.ts "reaches the running order, the ticket and the waiter at once"; e2e/guest-ordering.spec.ts:437 |
| 7 | S | First-time guest can declare an allergy only as a free note | a2 day1 #8, a4 O24 | ordering-faults | fix joined, not yet tried | apps/api/src/modules/ordering/guest-allergy.test.ts "stops the dish until they say yes, and is on the order, the ticket and the waiter's screen"; e2e/guest-ordering.spec.ts:380 |
| 8 | S | A set meal shows the guest no "Contains" line | a5 #11, guest #3 | ordering-faults | fix joined, not yet tried | e2e/guest-ordering.spec.ts:534 "a set meal says what it contains, and what each choice would add" |
| 23 | M | A table's minimum spend is not asked for at the till and cannot be charged after closing hour | a5 #3 | nightlife | open: still there. T2, 4 x 300 = 1,200 minimum, spent 910.00; at 03:20 pay screen shows 910.00 only, no shortfall, no manager; VIP page "There is no published night tonight"; paid 910.00 | none |
| 24 | M | A "Free" discount with a manager PIN ignores the comp limit and is missing from "Given away" | a5 #4 | nightlife | open: still there. Limit 200: Omar gave a 800.00 bottle Free with Sara's PIN; Sara still "can still give away AED 200.00"; night Profit "Given away AED 20.00" (only a 20.00 comp; 820.00 was given) | none |
| 25 | M | A new financial year never starts: last year's income and expenses stay in the accounts | a5 #6 | accounts-rest | open: still there. Rent 40,000.00 dated 15 Dec 2026 and 10,000.00 dated 1 Jan 2027: trial balance 1-2 Jan 2027 shows Rent 50,000.00; balance sheet "Profit so far -50,000.00", no retained line | none here (year-end.test.ts not in this copy) |
| 26 | M | Typed card holds: nobody is told to take or release the money on the terminal | a5 #7 | nightlife | open: still there. Hold 300 (B777), 800.00 walk-out: "Walk-out: AED 500.00 owed", no word to take 300.00 on the terminal. Hold 500 (A12345), all comped, "Close, nothing to pay": only "Paid AED 0.00", no word to release | none |
| 27 | M | A bar tab on a table with a minimum gets none and the table reads "Free" | a5 #12 | nightlife | open: still there. Tab opened on T1 (minimum 1,000.00), 800.00 bottle added: VIP T1 reads "Free, Minimum AED 1,000.00, Keep this table" | none |
| 28 | M | Cancelling a bank-matched expense warns of nothing and the line stays "Matched" | a5 #15 | accounts-rest | open: still there. Imported statement, matched DEWA 945.00, cancelled the expense: dialog says nothing of the bank; line stays "Matched"; "In the books only AED 945.00" | none |
| 29 | M | Money counted after closing hour leaves Friday's night with no sales | a5 #16 (bar #6) | nightlife | open: still there. 910.00 paid at 03:20: Friday Net sales 1,600.00 (the two walk-outs only), 910.00 is Saturday's "Sales today". Friday day report: Money taken has no cash line, drawer below says Cash sales 910.00 | none |
| 30 | M | Tabs left open at closing (and their held cards) are mentioned nowhere | a5 #16 (bar #7) | till-faults | open: still there. Closed shift with a tab open (800.00, 500.00 held): nothing in the count, the confirmation, next morning's home or the 12 notices (home only "2 orders, AED 800.00") | closing.test.ts "says how much of what is expected has not been counted yet" passed, but does not cover open tabs |
| 31 | M | Day report lists an unpaid walk-out under "Money taken" | a5 #16 (bar #8) | till-faults | open: still there. Day report "Money taken: Card (1) 300.00, House account (2) AED 1,300.00" for two unpaid walk-outs | none |
| 32 | M | A delivery whose answer was lost and is sent again is booked twice | a6 #3, storekeeper #1 | supply-rest | open | - |
| 33 | M | A dish cancellation sent again after a lost answer cancels a second one | a6 #4, storekeeper #2 | ordering-faults | open | - |
| 34 | M | A paid booking moved to a table with no deposit hides the money paid from guest and staff | a6 #5, booking #3 | venue-booking | open (fix on claude/venue-booking dff496e7, not in stage-5) | apps/api/src/modules/reservations/layout-booking.test.ts (on that branch) "shows the money to guest and staff after a move to a table that asks for none" |
| 35 | M | Waste recorded twice after a lost answer | a6 #9, storekeeper #6 | supply-rest | open | - |
| 36 | M | Purchase order made twice after a lost answer | a6 #9, storekeeper #7 | supply-rest | open | - |
| 37 | M | Planned price change made twice after a lost answer | a6 #9, manager #3 | guest-money | open | - |
| 38 | M | Guest is not told at cancelling what will be kept and what returned | a6 #10, booking #4 | venue-booking | open (fix on claude/venue-booking dff496e7, not in stage-5) | apps/api/src/modules/reservations/layout-booking.test.ts (on that branch) "says before a cancellation what is kept and what comes back" |
| 39 | M | A delivery price unlike the order is accepted without a word and becomes the ingredient cost | a6 storekeeper #8 | supply-rest | open | - |
| 40 | M | Special, branch, channel and happy-hour price changes leave no usable price history | a6 manager #4 | guest-money | open | - |
| 43 | M | A supplier price credit on goods partly used leaves books and stock apart until the 05:30 job | a5 bar #9 | supply-rest | open | - |
| 44 | M | No standard account for accrued expenses; month end says ready without asking | a5 #20, accountant #6 | accounts-rest | open: still there. Chart of accounts has no accrued-expenses account; month end checklist has no question about unbilled costs | none |
| 46 | M | Owner approves a discount on the phone without seeing the item (amount and reason show only when the request carries them) | a5 #13 | till-faults | open: partly. "Free" on a 800.00 bottle: owner's card shows only "Give discounts up to the manager limit, Omar, T1 #1, Manager's gift", no item or amount. 50%: "50% · Regular guest", no item or amount in money | e2e approvals.spec.ts (2 tests) passed; covers the cancel-item reason, not a discount's item/amount |
| 50 | M | Till payment screen opens on the full amount although a deposit is held | a6 booking smaller | till-faults | open: still there. VIP T3 with 200.00 deposit held, bill 90.00: pay screen "AED 90.00 Still to pay", Take cash and Card on 90.00; only a "Deposit" button, no amount held | none |
| 55 | M | Cash refund not rounded to the coin | a3 #10, a4 still there | till-faults | open: partly. Refund of 41.85 on a cash bill: "Hand the guest AED 41.75 in cash", drawer expected 542.00. But the step before confirming still reads "Cash AED 41.85 / Give back AED 41.85" | closing.test.ts "is handed over in coins that exist..." passed |
| 41 | M | A planned price change is recorded as made by "System", not by who planned it | a6 manager #1 | guest-money | fix joined, not yet tried | apps/api/test/price-change.test.ts "is true at once ... and says who did it" |
| 47 | M | Happy-hour percentage is taken off the company price, not the branch price, and the screen does not say | a6 manager smaller | guest-money | check | - |
| 48 | M | A saved unsent line keeps its old price however late it is sent (a happy-hour price can be parked) | a6 manager smaller | ordering-faults | check | - |
| 57 | M | Dishes sell out only at zero stock, not when less than a portion is left | a6 #7, storekeeper #3 | supply-rest | fix joined, not yet tried | apps/api/test/menu-follows-stock.test.ts "goes with the last one sold and returns with the next delivery" |
| 58 | M | The last portion is sold to two phones at once | a6 #7, storekeeper #4 | supply-rest | fix joined, not yet tried | apps/api/test/menu-follows-stock.test.ts "tells an order that comes too late, and gives the last one to one of two" |
| 59 | M | "Back on" for an out-of-stock dish keeps it on sale for ever | a6 #7, storekeeper #5 | supply-rest | fix joined, not yet tried | apps/api/test/menu-follows-stock.test.ts "takes a person at their word until the next delivery, and asks for a count" |
| 60 | M | A lost answer and reload orders or books twice | a5 #5, a6 #6, cafeteria #1, booking #2 and #6 | ordering-faults | fix joined, not yet tried | apps/api/src/modules/ordering/guest-resend.test.ts "is on the table once..."; e2e/guest-ordering.spec.ts:479; e2e/reservations.spec.ts:312 |
| 61 | M | Guest not told the service charge and fee rates before ordering | a5 #21, guest #4 | ordering-faults | fix joined, not yet tried | apps/web/src/pages/guest/order/charges.test.ts "names the rate of every charge, not only the charge" |
| 62 | M | Guest receipt does not add up when a tip was given | a5 #22, guest #5, a6 cafeteria #8 | ordering-faults | fix joined, not yet tried | apps/web/src/pages/guest/order/charges.test.ts "names the tip, which is paid on top of the bill" |
| 104 | F | A terminal decline shows no message; asking the machine with no answer says nothing | a5 #8 | pay-venue | open (f4b5c28e on claude/pay-venue changes the card screen; check it) | - |
| 105 | F | An unsure card payment is not marked on the table or bill list | a5 #10 | ordering-faults | open | - |
| 106 | F | Bank page shows "In the books only" as a figure with no list | a5 #15, accountant #4 | accounts-rest | open | - |
| 107 | F | A manager on the floor sees no approval request on till screens | a5 #17 | till-faults | open | - |
| 108 | F | Delivery-app order window covers payment and kitchen screens and returns after "Later" | a5 #18 | operator | open | - |
| 109 | F | Journal has no date filter | a5 accountant #7 | accounts-rest | open | - |
| 110 | F | Export tab starts on the current month, not the period just used | a5 accountant #7 | accounts-rest | open | - |
| 111 | F | "Minimum spend" cannot be found by page search and needs a night first | a5 bar #10 | nightlife | open | - |
| 112 | F | "Bill, paying cash" call stays after the bill is paid, until "Done" | a5 guest #7, a3 day3 friction 3 | ordering-faults | open | - |
| 113 | F | Phones offer "Pay on your phone" when online payment is off or never set up | a6 #8, cafeteria #3 | ordering-faults | open | - |
| 114 | F | Connections page says "Not yet tried" for online payment for ever, shows the raw provider id, no check button | a6 cafeteria #4 | setup | open (fix on claude/setup dd989963, not in stage-5) | apps/api/src/modules/setup/connections.test.ts (on that branch) "checks the payment company, and knows when money last came through it" |
| 118 | F | Earlier deliveries and bill deliveries show only date and amount | a6 storekeeper #13 | supply-rest | open | - |
| 120 | F | "Do not make it" on a planned price change leaves no record | a6 manager #2 | guest-money | open | - |
| 121 | F | Waiting list of planned changes: no author or old price, only on one page, made ones vanish | a6 manager #6 | guest-money | open | - |
| 123 | F | Lost answer on bulk price change: retry never says it was applied | a6 manager smaller | guest-money | open | - |
| 124 | F | Day report/Z movements: "Closing the shift" and "Foreign notes to the safe" stored in English (float now translated) | a3 #25, a4 still there | till-faults | open | - |
| 125 | F | Nobody untrained has tried owner set-up | a4 G6 | setup | open (needs a person) | - |
| 126 | F | No delivery app really connects (needs partner approval) | a4 G9 | operator | open (connection path added 8dfbd5c7; needs partners) | - |
| 127 | F | No alcohol sales report though age/alcohol reporting is expected | a4 P9 | segments | open (fix on claude/segments 732d8e83, not in stage-5) | apps/api/test/alcohol-report.test.ts (on that branch) |
| 128 | F | Kept no-show fee counted under phone orders in sales by order type | a4 A13 | insights | open | - |
| 115 | F | A publishable or nonsense key is saved as the payment secret key | a6 cafeteria #6 | pay-online | fix joined, not yet tried | apps/api/src/modules/payments/registry.test.ts "turns away what cannot be the key, and names the field" |
| 116 | F | Supplier order cancels on one tap, no confirm, no undo | a6 storekeeper #12 | supply-rest | fix joined, not yet tried | e2e/purchasing.spec.ts |
| 117 | F | Price list preselects kg/L instead of the pack, so a box price is saved per kg | a6 storekeeper #10 | supply-rest | fix joined, not yet tried | - |
| 119 | F | Empty Suppliers page tells the store keeper to add but has no button; panel shows editable fields with no Save | a6 storekeeper reach | supply-rest | fix joined, not yet tried | - |
| 122 | F | Planned price change applies after calendar midnight, mid bar night (read from code) | a6 manager smaller | guest-money | fix joined, not yet tried | apps/api/test/price-change.test.ts "can wait for Friday at six in the evening" |
| 129 | F | "Move table" joins tables unless the current one is untapped first (button now says Join) | a5 #19 | ordering-faults | check | - |
| 130 | F | Statements and Excel exports to hand over name no company or period (printed pages now carry a heading; Excel files and statement names not confirmed) | a5 #20, a4 A3 | accounts-rest | check | e2e/tax.spec.ts (heading prints once) |
| 131 | F | Corporate tax opens on the current year and has no Excel | a5 accountant #7 | accounts-rest | check | - |
| 132 | F | A second phone is asked to accept an allergy without being told which (may be deliberate) | a5 guest #7 | ordering-faults | check | - |
| 133 | F | After an allergy was told, going offline says "This has not reached the kitchen" (false alarm) | a5 guest path | ordering-faults | check | - |
| 134 | F | "New code" with the answer lost shows no message though the old card is dead | a6 cafeteria #7 | ordering-faults | check | - |
| 135 | F | Switching the payment company Off asks no confirmation (a "saved" message now exists in code) | a6 cafeteria #10 | pay-online | check | - |
| 136 | F | Till still shows the sold-out dish as available when the order is reopened | a6 storekeeper #11 | ordering-faults | check | - |
| 137 | F | New order and delivery without order leave price empty; disabled button gives no reason | a6 storekeeper #9 | supply-rest | check | - |
| 138 | F | Store keeper cannot see or change sold-out dishes | a6 storekeeper reach | supply-rest | check | - |
| 139 | F | Open baskets are repriced without a word | a6 manager #7 | ordering-faults | check (8741670a on claude/nightlife touches the guest basket) | - |
| 140 | F | Nothing to open on: code not on main (release state, not a code fault) | a4 G1 | setup | check (stage-5 has merged main; main contents not compared) | - |
| 141 | F | X/Z reports count gift card and pass sales under "Cash sales" | a3 day3 smaller | till-faults | check | - |
| 142 | F | Till pay-out is not an expense until entered again; nothing at closing asks | a3 day3 friction 5 | accounts-rest | check | - |
| 143 | F | Refused room charge leaves the bill "paid" | a3 day2 smaller | segments | check | - |
| 144 | F | Unpaid online beach booking sits on the floor as "Seated, waiting for payment" | a3 day2 smaller | segments | check | - |
| 145 | F | Sunbed map and floor sunbeds are two unrelated lists with the same names | a3 day2 smaller | segments | check | - |
| 146 | F | Owner cannot see which day passes are offered online | a3 day2 smaller | segments | check | - |
| 147 | F | Stamp value shown as owed but not in the accounts (intent not checked) | a3 day3 smaller | guest-money | check | - |
| 148 | F | Discounts report: "Approved by" empty and write-off not listed | a3 re-check | insights | check | - |
| 149 | F | "VAT and charges" guide step says VAT is added though prices include it | a2 day5 unclear | setup | check | - |
| 150 | F | Guide "Tills and printers" does not mention printers | a2 day5 unclear | setup | check | - |
| 151 | F | "Somebody is still practising" does not say who or where | a2 day5 unclear | setup | check | - |
| 152 | F | Dish library shows shisha items to a cafe with no shisha permit | a2 day5 unclear | dishes | check | - |
| 153 | F | Import has no size or milk column; a Variant column is silently ignored | a2 day5 unclear | setup | check | - |
| 154 | F | "Stock and suppliers" shows Done with no stock or price | a2 day5 unclear | setup | check | - |
| 155 | F | Sign-up asks no phone number for the seller console | a2 day5 unclear | operator | check | - |
| 156 | F | Published menu still headed "Ready to publish. Worth a look" | a2 day5 unclear | dishes | check (string still present) | - |
| 157 | F | Menu still shows "Guests" after taking a plan that should hide it | a2 branch state | operator | check | e2e/operator.spec.ts (not run) |
| 158 | F | sync recovery test "loses nothing the venue has" failed twice, cause unknown | a2 branch state | installer | check | apps/api/src/modules/sync/recovery.test.ts (not run) |
| 159 | F | Whole browser suite hits the sign-up limit (429), so CI would fail | a2 branch state | security | check (CI not run) | - |
| 160 | F | Split by item/seat: same-named dishes look identical; bills name no seat | a5 #9 | ordering-faults | fix joined, not yet tried | e2e/ordering.spec.ts:914 "equal dishes are told apart when a bill is split, and each seat's bill says its seat" |
| 161 | F | "Reverse this entry" posts on one tap, dated today | a5 #14 | accounts-rest | fix joined, not yet tried | e2e/ledger.spec.ts:263 |
| 162 | F | Order button greyed with the allergy "yes" box off screen on a phone | a5 guest #7 | ordering-faults | fix joined, not yet tried | no test found (66228e98, item-sheet footer) |
| 163 | F | "No connection" message stays after the connection returns | a5 guest #7 | ordering-faults | fix joined, not yet tried | no test found (66228e98, checkout.tsx) |
| 164 | F | Receipt that did not load offers no retry | a5 guest path | ordering-faults | fix joined, not yet tried | e2e/guest-ordering.spec.ts (17c79e91) |
| 165 | F | Pass sale recorded as "Gift card sold" | a3 #26, a4 still there | till-faults | fix joined, not yet tried | apps/api/src/modules/payments/closing.test.ts:114 "is called a pass in the list of payments and in the journal" |
| 166 | F | Paid ready bill loses its table number | a2 day1 #7, day6, a4 O7 | ordering-faults | fix joined, not yet tried | apps/api/src/modules/ordering/paid-food.test.ts "says which table paid food goes to..." |
| 167 | F | Kitchen role refused on Receive delivery | a2 day1 #6, a4 O8 | supply-rest | fix joined, not yet tried | apps/api/src/modules/purchasing/purchasing.test.ts:685; e2e/purchasing.spec.ts:615 |
| 168 | F | "Pay on your phone" offered while the venue has no internet | a2 day6 #1, a4 O9 | ordering-faults | fix joined, not yet tried | apps/api/src/modules/ordering/two-servers.test.ts "is not offered to pay while the venue has no line to the cloud" |
| 169 | F | Cashier, waiter, cook land on an empty office page after e-mail sign-in | a2 day3/day5 #5, a4 O14 | till-faults | fix joined, not yet tried | apps/web/src/entities/session/work-screen.test.ts; e2e/identity.spec.ts:320 |
| 170 | F | Guest phone cannot take an extra twice (max quantity unusable) | a1 A6, a4 partly | ordering-faults | fix joined, not yet tried | e2e/guest-ordering.spec.ts:409 |
| 171 | F | Profit page cannot show last month | a4 A4 | insights | fix joined, not yet tried | e2e/insights.spec.ts:252 |
| 172 | F | Report period resets when changing report; empty voids report says there were no sales | a4 A11-A12 | insights | fix joined, not yet tried | e2e/insights.spec.ts:252 (period); voids text 77f2e1ea |
| 173 | F | Excel sheets open left to right and two exports write dates as text | a4 A10 | insights | fix joined, not yet tried | apps/web/src/shared/lib/spreadsheet.test.ts:28 |
| 174 | F | A dish cannot be saved with an Arabic name only | a4 A9 | dishes | fix joined, not yet tried | apps/api/test/arabic-only-names.test.ts; e2e/catalog.spec.ts:291 |
| 175 | F | Blank page after every table-card print | a6 cafeteria #5 | ordering-faults | fix joined, not yet tried | e2e/floor.spec.ts (367113ae) |
| 220 | T | Shop says "with the kitchen" for an order wanted hours later | a6 booking #7 | ordering-faults | open | - |
| 221 | T | Practice payment page says "Bill N" in English on Arabic | a6 cafeteria #9 | pay-online | open | - |
| 223 | T | Pack names stay English on Arabic; no Arabic pack name field | a6 storekeeper | supply-rest | open | - |
| 224 | T | Screens say "Bill"/"Receipt" and "dish" unlike the glossary | a4 X2, X3 | guest-money | open | - |
| 225 | T | Code and tables use Booking/Chat words the glossary does not allow | a4 X4 | inbox | open | - |
| 226 | T | Glossary note missing for "Delivery apps" vs Aggregator | a4 X5 | operator | open | - |
| 222 | T | Waste log shows an always-empty Value column to the store keeper | a6 storekeeper | supply-rest | fix joined, not yet tried | - |
| 227 | T | Arabic invoice/receipt: "on" in the VAT line has no Arabic; credit note mixes two date styles | a4 A8 remainder | accounts-rest | check | - |
| 228 | T | Cooking doneness offers "on the side" | a5 waiter small | ordering-faults | check | - |
| 229 | T | Kitchen tickets and shift header show staff names in Latin letters | a5 waiter small | ordering-faults | check | - |
| 230 | T | Booking confirmation names the no-show fee but not late cancellation | a6 booking #7 | venue-booking | check | - |
| 231 | T | "A price changed" stays in the online basket after the new total shows | a6 manager smaller | ordering-faults | check | - |
| 232 | T | Arabic price history shows dish names in English and "System" | a6 manager smaller | guest-money | check | - |
| 233 | T | Docs do not say how a phone on venue Wi-Fi reaches the venue | a4 X10 | ordering-faults | check | - |
| 234 | T | Some legal numbers lack date and source | a4 X13 | segments | check (law work on claude/segments) | - |
| 235 | T | "1 bookings"; allergy chips in lower case | a3 day3 smaller | venue-booking | check | - |
| 236 | T | "Charge to a room" has no tip field; pick and hire lists English in Arabic; room total counts a refused charge | a2 day4 #11 | segments | check | - |
| 237 | T | English on Arabic screens where Arabic exists (sections, reasons, names, fee statement, accounts Excel) | a4 A7 | guest-money | fix joined, not yet tried | apps/web/src/entities/order/reason-in.test.ts; e2e/catalog.spec.ts (21295933) |
| 238 | T | Journal and notices write a month as "2027-03"; VAT entry shows a raw date | a4 A13, a5 accountant #7 | accounts-rest | fix joined, not yet tried | no test found (66228e98, ledger/common.tsx) |
| 239 | T | Arabic booking defaults the guest message language to English | a4 A13 | venue-booking | fix joined, not yet tried | no test found (66228e98) |
| 240 | T | Toast screen-reader label is "Notification" in every language | a4 A13 | setup | fix joined, not yet tried | no test found (66228e98, feedback.tsx) |
| 241 | T | Late-change button disappears with no reason or phone line | a6 booking #7 | venue-booking | fix joined, not yet tried | no test found (guest/booking/page.tsx:164) |
| 242 | T | Activity shows raw keys for planned and bulk price changes | a6 manager #5 | guest-money | fix joined, not yet tried | e2e/catalog.spec.ts (367113ae) |
| 243 | T | Bulk price change leaves extras and special prices unchanged without saying | a6 manager #8 | guest-money | fix joined, not yet tried | e2e/catalog.spec.ts (367113ae) |
| 244 | T | "Opening float" English on Arabic Z report | a3 #25, a4 still there | till-faults | fix joined, not yet tried | no test found (reports.ts blanks the float reason) |

## Closed

Tried since: 22, 42, 45, 49, 51, 52, 53, 54, 56.

Verified in earlier audits: 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 245, 246, 247, 248, 249, 250, 251.
