# Open faults, audits 1 to 6

Safety and money rows last tried on 472ddc2f, the code of `claude/round-5` 16abf469, except 26-28, 30, 31, 44, 46 (on b14c737b); others on a9840e52. Rank: **S** safety, privacy or security; **M** money or stock figures; **F** something does not work; **T** text and small things. **Nothing of rank S or M may be open, or untried, when the next release goes to `main`.**

A fault closes when it was tried on the running product and did not happen. "fix joined, not yet tried" is still counted here. `105` faults verified in earlier audits and `34` tried since are listed at the end by number only.

| Rank | S | M | F | T |
| --- | --- | --- | --- | --- |
| Open or not yet tried | 1 | 15 | 74 | 25 |

| # | Rank | Fault | Source | Owner | State | Test that proves it |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | S | Replacing a table's code does not end guest visits already started from the old card | a6 #2, cafeteria #2 | ordering-faults | open: partly. New code with lost answer and with none cut: the open phone is stopped ("This table has a new code"). Dropped: code not changed, so the phone goes on. Remains: on a cut the staff dialog stays open with no message. | ordering/guest-code.test.ts "stops the phones that scanned the old one...": pass; e2e/guest-ordering.spec.ts "a new code for a table stops a phone...": pass (neither covers the silent dialog) |
| 26 | M | Typed card holds: nobody is told to take or release the money on the terminal | a5 #7 | nightlife | open: partly. Notices now exist but read literally "WalkGuy: take {amount} on the card terminal (code B777)" / "release {amount}" (also Arabic), so no amount; they are only in the back-office bell, nothing at the till; walk-out dialog names no amount and with the code empty records 300 (and 500) as taken; "Close, nothing to pay" says only "Paid". Cut walk-out: done once (500 card, 300 account). Cause: widgets/notifications keeps the key amountFils, texts use {amount}. | money-rules.test.ts "a card hold typed by hand": pass (checks params, not the text) |
| 28 | M | Cancelling a bank-matched expense warns of nothing and the line stays "Matched" | a5 #15 | accounts-rest | open: partly. Expenses > Cancel now warns and opens the match (cut: cancelled once). But Journal > "Reverse this entry" on a matched 222.00 expense: no warning, line stays "Matched", expense still shows "Cancel", which then fails "already reversed". After either, the bank offers "Match: Expense" to the cancelled entry and accepts it. Also: confirm dialog has two buttons both named "Cancel". | books-and-bank.test.ts, ledger.test.ts: pass; ledger.spec.ts: 11 passed (none reverses a matched entry) |
| 30 | M | Tabs left open at closing (and their held cards) are mentioned nowhere | a5 #16 (bar #7) | till-faults | open: partly. Closed the night's drawer the same evening with 4 tabs open (one holding 500): not a word in count, close, home or notices. Seen only on Nights > Profit "Tabs still open". Next morning the next drawer close refuses ("Tabs are still open from last night", names none). Hole: an empty tab can be neither written off ("nothing to pay") nor closed at the till ("nothing on this bill"), so it can only be carried over, again each day. Cut on close and carry over: done once. | money-rules.test.ts "tabs left open at closing": pass (earlier night only) |
| 32 | M | A delivery whose answer was lost and is sent again is booked twice | a6 #3, storekeeper #1 | supply-rest | open: partly. Part of an order (5 of 10) lost and pressed again: 2 deliveries. Delivery without an order: 2 deliveries. Stock doubled both times. Whole order not retried. | purchasing.test.ts: passes; no test for a resend |
| 35 | M | Waste recorded twice after a lost answer | a6 #9, storekeeper #6 | supply-rest | open: still there. Waste 1 kg, lost, Save again: two entries, stock down 2 kg. | none |
| 36 | M | Purchase order made twice after a lost answer | a6 #9, storekeeper #7 | supply-rest | open: still there. Suggested order, lost, Save again: Order 1 and Order 2. | none |
| 37 | M | Planned price change made twice after a lost answer | a6 #9, manager #3 | guest-money | open: still there. "Plan the price", lost, pressed again: two waiting changes, both later done. | none |
| 39 | M | A delivery price unlike the order is accepted without a word and becomes the ingredient cost | a6 storekeeper #8 | supply-rest | open: still there. Ordered at 92.50, typed 97.50 at receiving: no word, saved, stock cost 19.50/kg. | none |
| 40 | M | Special, branch, channel and happy-hour price changes leave no usable price history | a6 manager #4 | guest-money | open: still there. Branch price 25 then 40, happy hour, set-meal surcharge 20 to 35 (by API): Price history shows none of them ("No price changes yet"). | none |
| 41 | M | A planned price change is recorded as made by "System", not by who planned it | a6 manager #1 | guest-money | open: still there. Price planned by the owner, made by the job: Price history "By System" (Arabic too, in English). | test/price-change.test.ts: passes; covers an immediate change only |
| 44 | M | No standard account for accrued expenses; month end says ready without asking | a5 #20, accountant #6 | accounts-rest | open: partly. Account "2030 Costs owed, bill not yet in" is in the chart and in manual entry. Month end still says "Ready to close" and asks nothing about costs not yet billed. | books-and-bank.test.ts (2030 in chart): pass; no month-end test |
| 47 | M | Happy-hour percentage is taken off the company price, not the branch price, and the screen does not say | a6 manager smaller | guest-money | open: still there. Company latte 20, branch price 40, happy hour 50%: till price 10.00 (usual shown 20). Offer form does not say. | catalog.test.ts "charges a branch its own price and happy hour only while it is on": pass, and asserts this behaviour |
| 48 | M | A saved unsent line keeps its old price however late it is sent (a happy-hour price can be parked) | a6 manager smaller | ordering-faults | open: still there. Latte saved unsent at 10.00 in a half-price offer; offer ended (menu 20.00); Send: stays 10.00, no word. | none |
| 50 | M | Till payment screen opens on the full amount although a deposit is held | a6 booking smaller | till-faults | open: still there. T3 with AED 200 deposit held, bill 75: pay screen "AED 75.00 still to pay", cash and card on 75; only a "Deposit" button, no amount held. | nightlife.test.ts "ties a VIP deposit to its booking...": pass; does not cover the amount on screen |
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
| 252 | F | Till: tap a dish twice, then an extra: "A price changed" although none did, and Send is disabled | browser run on round-5 | ordering-faults | fixed on claude/audit, not in round-5 | e2e/ordering.spec.ts "a waiter takes an order on a phone..." |
| 253 | M | A manager approving a price change on the phone sees the old price, not the new one | tried on b14c737b | till-faults | open | - |
| 254 | F | An empty bar tab can be neither closed nor written off and blocks the drawer close | tried on b14c737b | nightlife | open | - |

## Closed

Tried since: 1, 3, 4, 5, 6, 7, 8, 22, 23, 24, 25, 27, 29, 31, 33, 34, 38, 42, 43, 45, 46, 49, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62.

Verified in earlier audits: 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 245, 246, 247, 248, 249, 250, 251.
