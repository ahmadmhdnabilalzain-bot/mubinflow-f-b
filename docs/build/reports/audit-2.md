# Audit 2: whole days through the product

`claude/stage-4` at cfd884f, played on 2 January 2027 through the real server and browser. No product code was changed. This file is on `claude/audit`, not `claude/audit-2`: the session may push only there.

Six days: restaurant, nightclub, café rush hour, hotel breakfast with a catering event, a new owner, and the internet lost at a venue with its own server. Each day was played by a separate reader; the full records, with the number tables and steps, are below. "Reproduced" means the reader ran it. I re-ran only what the last column of the first table says.

## The state of the branch

| Check | On cfd884f | Since (cf3a721) |
| --- | --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | pass | not run again, except build |
| `npx vitest run` | 1829 passed, 7 failed, 8 skipped | of the failing files, one test still fails: `every-endpoint.test.ts`, "keeps secrets as fingerprints or encrypted": `purchasing.order_send.link_key` is not in its list |
| `pnpm e2e`, whole suite | 99 passed, 44 failed | see below |
| `pnpm e2e` in smaller batches (purchasing, reservations, segments, setup, stock, sync, tax, upkeep) | 43 passed | not run |
| `e2e/operator.spec.ts` alone | 1 failed, 4 passed | still fails |

- **43 of the 44 browser failures are the sign-up limit.** The suite signs up more than the 100 companies an hour that `identity/sign-up` now allows, and gets `429`. Those 43 pass in batches. CI runs the suite whole, so I expect it to fail; I saw no CI run for `claude/stage-4`. Package: security.
- **The other one is real:** `e2e/operator.spec.ts:40`, the menu still shows "Guests" after taking a plan that the test expects to hide it. Package: operator.
- `sync/recovery.test.ts` ("loses nothing the venue has") failed twice on cfd884f and passed once on cf3a721, which did not change sync. Treat it as unreliable until the cause is known. Package: installer / sync.
- A seventh failure was the database running out of connections on this machine; it passed when run again.

## Urgent faults, ordered by harm

"Day" points to the record below. All were reproduced by the day's reader.

| # | Fault | Day | Package | Note |
| --- | --- | --- | --- | --- |
| 1 | Moving items to another table drops the allergy; a cashew dish is then accepted | 1 | ordering-faults | I re-ran it: fails on cfd884f, **fixed on ordering-faults** 6b9efbf |
| 2 | Saving the allergy window on a second screen erases an allergy added meanwhile | 1 | ordering-faults | Not re-run on ordering-faults |
| 3 | An allergy ticket goes to ready by tapping its lines | 1 | ordering-faults | I re-ran it on ordering-faults: refused with `allergy_unseen`, **fixed there** |
| 4 | An allergy noted on a phone booking never reaches the order or the kitchen (new) | 1 | ordering-faults or guest-rest | `openForReservation` does not copy the notes |
| 5 | Minimum-spend top-up stays when the table orders more: billed AED 3,500 against a 2,000 minimum; once cancelled it cannot be charged again | 2 | nightlife | |
| 6 | "Correct buyer details" or a credit note on a catering invoice, then "Take money": the client pays twice and VAT is booked twice | 4 | segments | |
| 7 | Back-office "Refund" gives no money back, prints "Difference refunded", and the line can no longer be refunded | 4 | guest-money with accounts-rest | |
| 8 | Card money for a company bill over AED 10,000 lands "on no bill": no address field at the till | 4 | till | Audit D2, not fixed |
| 9 | Gift card and pass sales reach no drawer and no account; a sold pass cannot be used | 3 | guest-money | Audit B2, B3, not fixed here |
| 10 | Refunding a meal paid by the hotel package credits the guest's room with money never charged | 4 | segments | |
| 11 | A comp on a bill using entry credit burns AED 45 of the guest's credit and records 15 instead of 75 | 2 | nightlife | |
| 12 | Staff get no age or ID prompt when adding alcohol | 2 | ordering-faults | Audit C7, D5. That branch has ID work; not checked |
| 13 | Menu import reads "1,5" as AED 15.00 and the check table shows no price | 5 | setup | |
| 14 | A pre-order sent days ahead never shows on the kitchen screen (audit A1) | first audit | ordering-faults | I re-ran it on ordering-faults: **fixed there** |

## Other faults, ordered by harm

| Fault | Day | Package |
| --- | --- | --- |
| No way back from a forgotten password | 5 | guest-money |
| "Print receipt" with no printer: "Close" does nothing and the till is stuck | 5 | till |
| A free coffee leaves the counter on a 0.00 screen saying it "is being paid", with no button (also a zero bill in the club) | 3, 2 | till |
| A refunded sunbed stays booked | 4 | segments |
| Catering "Invoice" button is a dead link | 4 | segments |
| Catering invoices can never be e-invoiced: no emirate on the event | 4 | segments |
| Paid bills with food ready lose their table number | 1, 6 | ordering-faults |
| Kitchen role gets "not allowed" on Receive delivery, which its menu offers | 1 | supply-rest |
| The venue's guest page offers "Pay on your phone" with no internet and then holds the bill (practice provider) | 6 | guest-money or guest-rest |
| The counter basket hides size and milk | 3 | till |
| A swapped milk does not grow with the size: oat milk under-deducted | 3 | supply-rest |
| A refund can take a stamp card below zero | 3 | guest-money |
| New dishes cannot be imported into a live menu, and the message gives no way forward | 5 | setup |
| Cashier, waiter and kitchen land on an empty back-office page after signing in | 3, 5 | till or setup |
| Discounts report names the waiter for a manager's comp and write-off | 2 | insights, ordering-faults |
| Tax invoice prints the emirate as "DXB" | 5 | accounts-rest |
| Modifier names are English only on the Arabic invoice line (audit D3) | 3 | accounts-rest |
| "Run out" does not say which dish or how many are left | 3 | till |
| A "paid" practice order stays on the kitchen screen after practice ends | 3, 5 | setup |
| Guest menu lists "Entry" and "Minimum spend top-up" at AED 0.00, "priced by weight" | 2 | guest-rest |
| Room-charge Excel says "Enter by hand" for package meals; a refused charge can be sent again after its refund | 4 | segments |
| 100 catering guests are counted as 300 | 4 | segments |
| Two staff can have the same PIN and name; "Your business" stays "To do" without saying what is missing | 5 | setup, people-rest |
| A first-time guest can declare an allergy only as a free note | 1 | guest-rest |
| The receipt link is gone after reloading the table page | 1 | guest-rest |

## Do the numbers agree?

Yes, to the fil, on every ordinary path played: guest's phone, invoice, drawer, shift, sales report, stock, ledger, profit and VAT return. After the outage all 261 synced rows compared were identical, with no invoice gap, loss or double. Where they did not agree: the comp (fault 11), the top-up (5), the double charge (6), the back-office refund (7), gift cards (9), oat milk, stamp cards, catering guest count, and the imported price (13). The stock page is AED 2.00 under the ledger until the 05:30 job, by design.

## The first audit's faults seen again

| Fault | cfd884f | ordering-faults 6b9efbf |
| --- | --- | --- |
| A1 pre-order vanishes | not re-run | fixed |
| A2 move drops allergies | not fixed | fixed |
| A3 stale allergy window | not fixed | not checked |
| A4 ready by tapping lines | not fixed | fixed |
| B2, B3 passes and gift cards | not fixed | (guest-money) |
| C7, D5 no ID prompt | not fixed | not checked |
| D1 VAT sentence on the guest's phone | **fixed** | |
| D2 buyer address at the till | not fixed | not checked |
| D3 modifiers in Arabic on the invoice | not fixed | not checked |
| E6 password reset | not fixed | (guest-money) |

## Counts per area

Checklist states on `claude/stage-4`; "done" now needs code, test and screen. The per-chapter table is at the top of [CHECKLIST.md](../../CHECKLIST.md).

| | Items | done | partly | missing | being built |
| --- | --- | --- | --- | --- | --- |
| All checklist items | 298 | 100 | 130 | 41 | 27 |
| Must | 122 | 54 | 56 | 1 | 11 |
| Customer requests | 27 | 13 | 10 | 3 | 1 |
| Authority rules | 73 | 55 | 7 | 2 | 9 |
| Venue type features | 54 | 31 | 11 | 4 | 8 |

86 rows that other sessions had changed on their own branches were left as they wrote them, so these counts mix the two. "Done" still means not merged to `main`.

## Limits

- One reader per day; I re-ran the gate, faults 1, 3 and 14, and the failing tests. The other faults rest on the readers' runs and were not run a second time.
- No real payment company, card terminal, printer, phone system, e-invoice provider or hotel system. Some setup was done through the API; each day says where.
- Arabic was looked at on the main screens of most days, not on all.
- Days ran on the real clock of one morning; no real wait across midnight or a month end.


---

## Day 1: full record
## Audit 2, day 1 (stage-4, cfd884f, real server and browser, clock 2 Jan 2027)

### URGENT
Someone can be harmed (allergies). Faults 1 to 4 below. Faults 1 to 3 appear to be fixed by commit 8f39b35 on `claude/ordering-faults` (not run by me), which is NOT merged into this commit (`git log cfd884f..origin/claude/ordering-faults`). Fault 4 is new and that branch does not appear to change it. Also fault 5: the demo test, and so the whole test run, fails on this commit.

### Day 1, restaurant

#### What was played (steps, screen or API)
Fresh company "Olive Table" (Dubai, TRN), database `mubinflow_w2_day1`, port 4020, development mode (practice payment and email senders).
- Screen: sign-up, company details and TRN, table setup (18 tables), phone call window and booking from it, arrive and seat, guest's QR page (390 px), send order with a dish note, waiter order screen and allergy dialog, kitchen screen (English and Arabic), test payment company switched on, pay on the phone with AED 10 tip, guest receipt (English and Arabic), invoices list, A4 invoice, stock, suggested order, save and email the order, supplier's confirm link (Arabic), receive delivery, supplier bill, recipes, accounts, VAT return (English and Arabic), profit, reports, shift open, second order, cash at the till, blind count and close, Z report, missing regulars (demo data, Arabic).
- API (no screen used): staff accounts, menu and dishes, ingredients, recipes, reorder levels, supplier and price list, opening delivery with its bill, phone line, move-lines for the allergy re-check. The phone system was a signed webhook from a script.

#### Numbers
| Figure | Expected | Where read | Actual | Agrees |
|---|---|---|---|---|
| Order 1 total (2x60 + 28 + 2x22) | 192.00 | guest phone, waiter, invoice | 192.00 | yes |
| VAT in it | 9.14 | guest phone, A4, VAT return | 9.14 | yes |
| Paid with tip | 202.00 | gateway page, receipt, ledger 1210 | 202.00 | yes |
| Invoice number | B1-000001, then B1-000002 | invoice list | same | yes |
| Stock after order 1 | chicken 4.5 kg, rice 9.7, chickpeas 4.85, tahini 4.9, lemon 4.82, sugar 9.96 | stock movements and page | same | yes |
| Food cost order 1 | 23.02 | stock, profit, ledger 5000 | 23.02 | yes |
| Low-stock alert (level 4.9 kg) | raised on the sale | notifications | raised, 4.5 kg | yes |
| Suggested order | 2 x 5 kg at 150 = 300.00 | orders page | 300.00 | yes |
| Bill GF-0002 (price up to 180 a box) | 360 + 18 = 378.00 | bills | 378.00 | yes |
| Grilled chicken recipe cost after the bill | 10.60 (chicken at 34.00/kg, average of last bills) | recipes | 10.60, was 9.60 | yes |
| Order 2 (35 + 22), VAT | 57.00, 2.71 | till, A4 | 57.00, 2.71 (lines 1.66 + 1.05) | yes |
| Drawer (500 float + 57) | 557.00 | blind count, Z, day report | 557.00, no difference | yes |
| Sales, net, VAT for the day | 249.00, 237.15, 11.85 | sales report | same | yes |
| Ledger sales | 237.15 | 4000 + 4010 | 174.30 + 62.85 = 237.15 | yes |
| VAT return Q1 box 1b | 237.15 / 11.85 | VAT return | same | yes |
| Box 9 (495 + 360) | 855.00 / 42.75 | VAT return | same | yes |
| Profit (237.15 - 23.66) | 213.49 | profit page | 213.49 | yes |
| Trial balance | balanced | ledger tables | balanced | yes |
| Stock value | ledger 1400 = 831.34 | stock page 829.34 | differs 2.00 | by design until the 05:30 job (docs/modules/ledger.md) |
| Layla after paying | 1 visit, 192.00 | guests list | same | yes |

#### Faults, ordered by harm

**1. Saving the "Guests, allergies and notes" dialog erases an allergy added meanwhile (audit A3: NOT fixed here).**
Harm: a nut or fish allergy silently disappears from the table, the ticket and the warnings.
Steps: open one order on two screens; open the dialog on both; on A tick "fish", Save; on B type a note, Save.
Happened: allergies went from `["fish"]` to `[]`. Expected: fish stays.
Files: apps/web/src/features/ordering/order-dialogs.tsx. Package: ordering-faults (merge it).

**2. Moving items to another table drops the table's allergies (audit A2: NOT fixed here).**
Steps: table 5 with allergy peanuts and one Hummus sent; table 6 with an order; move table 5's line to order 6.
Happened: order 6 has no allergy. Expected: peanuts goes with the food.
Files: apps/api/src/modules/ordering/application/orders.ts. Package: ordering-faults.

**3. Tapping the dish lines takes an allergy ticket to "ready" without "I saw the allergy" (audit A4: NOT fixed here).**
Steps: ticket with an allergy on /pos/kitchen; tap each dish line.
Happened: after the first taps the acknowledge button turns into "Ready"; all three taps finish the ticket. Expected: acknowledgement first.
Files: apps/web/src/features/ordering/ticket-card.tsx, ordering/application/kitchen.ts `bumpLine`. Package: ordering-faults.

**4. An allergy told on the phone stays on the booking and never reaches the waiter or kitchen (new).**
Steps: incoming call, "Book a table", under More type the note "Peanut allergy, said on the phone"; on /host press Arrived, then Seat.
Happened: the order opened for them has `note: null`, `allergies: []`; neither the order screen nor the ticket shows anything. Only the host's data holds it. Expected: the booking's notes and wishes on the order.
Files: apps/api/src/modules/ordering/application/events.ts `openForReservation` (copies name, covers, guest; not notes). Package: ordering-faults or guest-rest.

**5. `pnpm seed` and `apps/api/src/demo/demo.test.ts` fail with `409 leave_overlaps` (new, a merge seam).**
Harm: the test run is red, so this cannot go to main; the demo restaurant stops after about 95% (no messages, brunch, deliveries, console, finished setup).
Steps: `pnpm db:start && pnpm seed` on an empty database, or `npx vitest run apps/api/src/demo/demo.test.ts` (1 failed, 8 skipped).
Cause: apps/api/src/demo/index.ts calls `planRota` twice (lines 70 and 85); the second adds the same leave again. Package: people-rest.

**6. A cook has "Receive delivery" in the menu and gets "You are not allowed to do this" (new).**
Harm: in a venue without a store keeper on shift, deliveries cannot be booked in by the kitchen, as the role promises.
Steps: sign in with the Kitchen role, open Stock and suppliers, Receive delivery.
Happened: 403 on `/api/purchasing/orders` and `/api/purchasing/receipts` (needs `purchasing.view`; kitchen has only `purchasing.receive`). The page is useless.
Files: packages/contracts/src/purchasing (permissions.ts and the endpoints' permission), apps/web/src/pages/console/purchasing/receive/page.tsx. Package: supply-rest.

**7. Paid before serving (phone or till): the "Food ready" card no longer says which table (new).**
Steps: guest at table 1 orders and pays on the phone; kitchen marks ready; open /pos as a waiter.
Happened: card "#1, Food ready, 192.00" under "Without a table"; table 1 shows Free. `board` returns `tableIds: []`. Day 6 showed the same after payment at the till: four ready orders side by side, none with a table number (day6/v-pos-ar-offline.png). Expected: the card keeps table 1 until served.
Files: ordering/application/orders.ts `board` / `release`. Package: ordering-faults (its branch touches released tables; not checked whether it cures this).

**8. A first-time guest cannot declare an allergy on the table page (gap).**
Only a free-text note per dish: "PEANUT ALLERGY, please be careful" gives no allergy banner and nothing to acknowledge until a waiter ticks it (which then did reach the sent ticket correctly). Package: guest-rest.

**9. The receipt link on the guest's phone is gone after reloading the table page (small).**
Steps: pay on the phone, then scan the code again: "The bill is paid" with no "Open the receipt". Package: guest-rest.

Fixed since the first audit, as seen today: D1 (the guest phone now says "Prices include 5% VAT").

#### Not played, and why
- Real phone system, payment company, email, WhatsApp, printers: no accounts or hardware (practice senders).
- Card terminal, split bills, refunds, discounts, e-invoice sending, corporate accounts: outside the day's story.
- "Regular who stops coming" was looked at in the half-seeded demo data (the alert and /guests/slipping work), not built by hand.
- Audit A1, E1, D2, B-items: not re-checked.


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

## Day 3: full record
## Audit 2, day 3: a café at rush hour (commit cfd884f)

### URGENT (both known from the first audit, both still there)

- **B2, money taken for nothing:** a prepaid pass can be sold but the till has no way to use it. Not fixed.
- **B3, money and debt not in the books:** issuing a gift card or pass records no money in any drawer and nothing in the ledger. Not fixed.

### Day 3: café "Cardamom Corner" (the company set up on day 5)

#### What was played (screens unless marked "API")
- Made "Cup size" and "Milk" groups, attached them to Flat white and Cappuccino. Imported opening stock from CSV. Set one stamp card (9 stamps, 10th coffee free), issued a gift card AED 100 and a pass "10 flat whites" AED 180.
- API: recipes for Flat white, Large, Oat and Almond; one guest; reading reports, ledger and VAT return; a burst of 30 orders.
- Four screens at once: two tills (Asha, Noura), a waiter's phone, a kitchen screen. Two shifts (float 200 and 100).
- Counter sales with sizes and milk; name on cup and cup labels (Arabic name); split cash + gift card with a tip; double taps; two tills taking the last croissants; two tills paying one bill; stamps and a free coffee; table QR order from a guest's phone, added to by the waiter, paid half cash half card.
- Refunds: one drink (gift card + cash), a whole card sale, a cash item. Grinder waste. Blind cash up of both drawers. Reports, VAT, profit, accounts, shifts; counter, loyalty and reports in Arabic.

Worked well: double taps took one payment and one refund; the second till on one bill was told "already paid"; the countdown refused the till that asked for one croissant too many; 30 simultaneous orders got 30 different numbers in a row (8 to 37); both drawers matched to the fil; VAT return, sales report, home and accounts agree.

#### Numbers
Invoices: 36.00, 57.50, 28.00, 14.00, 98.00, 0.00 (free coffee), 45.50 = 279.00. Credit notes: 28.00, 28.00, 14.00 = 70.00.

| Figure | Expected | Where read | Actual | Agrees? |
|---|---|---|---|---|
| Large Oat flat white | 22+4+3.50 = 29.50 | counter, receipt | 29.50 | yes |
| VAT in 57.50 | 2.74 | receipt | 2.74, net 54.76 | yes |
| Guest phone Large Oat cappuccino | 31.50, VAT 1.50 | phone | same | yes |
| Refund of one 28.00 drink, paid 27.50 card-gift + 30 cash | 27.50 gift + 0.50 cash | refund screen | same | yes |
| Gift card after refund | 100.00 | gift card list | 100.00 | yes |
| Drawer Till 1 | 200+36+35+98+22.75 = 391.75 | close shift (blind) | 391.75 | yes |
| Drawer Till 2 | 100+14-0.50-14 = 99.50 | X report, close | 99.50 | yes |
| Sales incl. VAT | 279-70 = 209.00 | report "By day" | 209.00 | yes |
| VAT | 13.29-3.33 = 9.96 | report, VAT return Jan (API), ledger 2200 | 9.96 | yes |
| Net sales | 199.04 (food 13.33, drinks 185.71) | home, VAT box 1b, ledger | same | yes |
| Card money on the way | 28+22.75-28 = 22.75 | ledger 1200 (API) | 22.75 | yes |
| Tips owed | 5.00 | ledger 2400 (API) | 5.00 | yes |
| Opening stock | 970.00 | ledger | 970.00 | yes |
| Cost of sales, as the recipes are set | 14.81 (sale before the recipe existed has none) | profit, ledger | 14.81 | yes |
| Waste, 18 g beans | 1.62 | accounts | 1.62 | yes |
| Stock value | 970-14.81-1.62 = 953.57 | ledger 1400 | 953.57 | yes |
| Profit | 199.04-16.43 = 182.61 | home, profit, accounts | 182.61 | yes |
| Oat milk in a **Large** drink | 200 ml (150 scaled by 4/3) | stock movements (database) | **150 ml** | **no** |
| Owed to guests: gift + pass | 280.00 in the books | ledger | **0.00** (no account entry at issue) | **no** |
| Stamps after refunding a drink already counted toward a free one | 0 or more | loyalty page, API | **-1**, "Stamp cards AED -0.34" | **no** |

#### Faults, ordered by harm (all reproduced)

**1. Prepaid pass cannot be used (audit B2): not fixed.**
Harm: the guest paid 180.00 and cannot redeem.
Steps: Gift cards and passes, Issue, Prepaid pass; at the till open a bill: methods are Cash, Card, Gift card, Charge to room, House account, Staff meal, Bank transfer.
Package: guest-money.

**2. Gift card and pass sales are not money anywhere (audit B3): not fixed.**
Harm: the cash the cashier takes for a card makes the drawer "over"; the debt of 280.00 is not in the accounts. The issue dialog says "Take the payment at the till" but the till has nothing to sell it with. When a card is spent, ledger 2310 is debited with no earlier credit.
Steps: issue a card AED 100; look at accounts and the drawer.
Package: guest-money.

**3. A free coffee leaves the counter on a dead screen with a false message.**
Harm: at rush hour the cashier cannot finish the sale; the order stays open on the tables screen at 0.00.
Steps: guest with 9 stamps, one Flat white, Take payment, press "Free coffee". The page shows AED 0.00 and "The whole bill is being paid right now. Finish or close the payment beside this." There is no button. Only way found: Tables, order #, Bill, "Close, nothing to pay".
Files: `apps/web/src/pages/pos/pay`, `apps/web/src/features/ordering/bill-dialog.tsx` (has "Close, nothing to pay"). Package: till (with guest-money).

**4. The counter basket does not show size or milk.**
Harm: the cashier cannot check the drink or explain the price; a wrong milk (which may be an allergy matter) is seen only by the barista. Lines read "Flat white 29.50", "Cappuccino 28.00"; the payment page lists no items at all.
Steps: `/pos/counter`, add Flat white Large, Oat milk.
Files: `apps/web/src/pages/pos/counter`. Package: till.

**5. Bigger sizes do not use more of a swapped milk, and a swap is the same quantity for every dish.**
Harm: stock of oat and almond milk drifts every day and drink cost is too low. "Large" scales only the dish's own recipe; the milk added by the "Oat milk" option is a fixed 150 ml, also in a flat white whose dairy recipe is 130 ml.
Steps: recipes Large = 133.33%, Oat = leave out full fat milk, add 150 ml oat; sell Large Oat cappuccino: movements are 24 g beans, 150 ml oat.
File: `apps/api/src/modules/stock/domain/recipes.ts` (`usableQuantities`). Package: supply-rest.

**6. A refund can take a stamp card below zero.**
Harm: the guest shows "-1 of 9", the loyalty page shows negative money owed (AED -0.34) and "Still owed to guests" 279.66.
Steps: earn 9 stamps over two visits, use them, refund one drink from the first visit.
Package: guest-money.

**7. Modifier names print in English only on the Arabic line of the invoice (audit D3): not fixed.**
Receipt B1-000002: "+ Large", "+ Oat milk" under the Arabic name.
File: `apps/web/src/features/tax/receipt.tsx`. Package: accounts-rest.

**8. Running low is not shown, and the refusal names nothing.**
Harm: two cashiers promise croissants that are gone. The tile shows no "3 left"; when one is left and two are asked for, the message is "This has run out." with no dish and no number, and it covers the "Take payment" button.
Steps: Sold out, croissant, count 3; two tills each add 2 and press Take payment together. (The server does send the name and the number left.)
Package: till / ordering-faults.

**9. A practice order that was "paid" stays on the kitchen screen after practice has ended.**
Harm: on the first real morning the kitchen still has a ticket "PRACTICE: do not make", turning Late, with the same order number "#1" as the first real sale.
Steps: practise, send a counter order, take the pretend payment, End practising, open the kitchen screen (still there 16 minutes later).
Why: the practice order is "closed", and only "open" ones are cleared: `apps/api/src/modules/ordering/application/practice.ts` (`clearPracticeOrders`, `discardPractice`). Package: setup.

#### Unclear or missing (seen, smaller)
- No way to give the cup name at the counter or on the payment page; it is typed afterwards on the Cups screen.
- Kitchen staff and waiters land on an empty "Hello ..." page after PIN sign-in (see day 5, fault 5). On the waiter's phone it is blank but for a menu button.
- Safe account shows -300.00 after two opening floats, since no opening safe balance is ever asked for.

#### Re-checked from the first audit
| Fault | On this commit |
|---|---|
| B2 pass cannot be redeemed | not fixed |
| B3 gift cards not booked | not fixed |
| D1 guest phone "5% VAT is added" | **fixed** ("Prices include 5% VAT") |
| D3 modifiers English only on receipt | not fixed |

#### Not played, and why
- Real card terminal, printers and drawer: none. Card answers were pressed by hand.
- Venue server and offline selling, online payment, e-invoicing: out of the time for this day.
- Loyalty points (only the stamp card), tip sharing, pay in / pay out, deposits.
- Double send without an answer (audit E1): not re-run.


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


---

## Day 5: full record
## Audit 2, day 5: a new owner from sign-up to first sale (commit cfd884f)

**Nothing URGENT.** A new owner can sign up, set up, practise, go live and sell using only the screens, in English and in Arabic. The faults below are dead ends and traps on the way.

### Day 5: new café "Cardamom Corner" (English), second café "ركن الهيل" (Arabic)

#### What was played (screens unless marked)
- Sign-up, including empty and short-password errors. Setup guide: business, VAT and charges, 8 tables (10 in Arabic), one kitchen screen (two stations in Arabic), sample menu of 12 dishes, publish.
- Dish library: searched with a spelling mistake, added Cappuccino and Baked cheesecake with starter recipes.
- Menu import from CSV: into the live menu and into a new draft, then undo. Undo archived all 4 imported dishes.
- Floor plan and table QR card sheet (8 cards, both languages on each). Team: 5 people with PINs.
- Paired a till with the code, signed in by PIN, practise mode (manager PIN, counter order, cash; screen says no money and no invoice), go live refused while practising, then go live.
- First sale at the till: open shift AED 200, Flat white + Butter croissant, cash AED 50, change AED 14, receipt B1-000001.
- Arabic: whole guide, go live, counter sale, card payment "approved", receipt. Arabic layout and wording on these pages looked right.
- Wrong password 7 times, then the right one (let in).
- Seller console: `operator-owner` made with the CLI (no screen for the first seller account, as documented), two-step sign-in, customer list and customer page.
- API used only to read menus and items after imports.

#### Numbers
| Figure | Expected | Where read | Actual | Agrees? |
|---|---|---|---|---|
| Change on AED 50 for 36.00 | 14.00 | till | 14.00 | yes |
| VAT in 36.00 (inclusive) | 1.71 (36*5/105) | receipt | 1.71, net 34.29 | yes |
| VAT in 22.00 | 1.05, net 20.95 | Arabic receipt | 1.05, 20.95 | yes |
| Sales today without VAT | 34.29 | owner home | 34.29 | yes |
| Cash in drawer | 200 + 36 = 236.00 | owner home | 236.00 | yes |
| Best seller croissant | 14/1.05 = 13.33 | owner home | 13.33 | yes |
| Practice order in sales/drawer | nothing | owner home | nothing | yes |
| Imported price cell `1,5` | refused, or 1.50 | draft menu | **15.00** | **no** |

#### Faults, ordered by harm (all reproduced)

**1. No way back from a forgotten password (audit E6): not fixed.**
Harm: an owner who forgets it is locked out of the business; the seller console has no reset either.
Steps: open `/login`; there is no "forgot password". Open the customer in `/operator`; no reset action.
Package: guest-money (per HANDOVER).

**2. "Print receipt" with no printer is a dead end: "Close" does nothing.**
Harm: every new café without a receipt printer. The till screen is replaced by the receipt; on an installed or kiosk screen with no Back button the cashier is stuck.
Steps: take a payment, press "Print receipt", press "Close". Expected: back to the till. Happened: stays on `/print/receipt/...`.
Files: `apps/web/src/features/tax/receipt.tsx:86` (`window.close()`), `apps/web/src/features/payments/printing.ts` (navigates in the same tab). Package: till.

**3. Menu import reads a comma as nothing: `1,5` becomes AED 15.00, and the check table shows no prices.**
Harm: dishes sold at 10 or 100 times the price (`12,50` would become 1,250.00, by the same code), unseen until on the menu.
Steps: `/setup/imports`, Menu, CSV with price `"1,5"`, "A new draft menu", Check, Import. Cinnamon Roll is 15.00. The result table has Row, Name, What happens, Problem only.
Files: `apps/api/src/modules/catalog/domain/import.ts` (`replace(/aed|درهم|,|\s/gi, '')`), `apps/web/src/pages/console/setup-imports/page.tsx`. Package: setup.

**4. New dishes cannot be imported into a live menu, and the message does not say what to do.**
Harm: dead end. The owner who picks their own published menu gets every row "Left out: Check allergens, pork and alcohol" (or "Add the Arabic name" first). There is no column or tick on the screen that can satisfy it, even with an Allergens column filled.
Steps: publish the sample menu, import a CSV with "Add new dishes to: Sample menu". Only "A new draft menu" works, then each dish is opened one by one to confirm.
Files: `apps/api/src/modules/catalog/application/import.ts`, setup-imports page. Package: setup.

**5. A cashier who signs in on the paired till lands on an empty back-office page.**
Harm: "Hello Asha" and a side menu with Settings, Team, Money. No button to the till; a new cashier has to find Sell, then Till.
Steps: pair a screen as "Till", pick a cashier, enter the PIN. Expected: the till.
Seen the same for the kitchen and waiter sign-ins on day 3. Package: till (or setup).

**6. The tax invoice prints the emirate as a code: "..., Dubai, DXB" / "شارع الوصل، دبي, DXB".**
Harm: every invoice of every customer shows an internal code, in both languages.
File: `apps/web/src/features/tax/receipt.tsx:109` (`{seller.emirate}`). Package: accounts-rest.

**7. Two people can be given the same PIN, and the same name, without a word.**
Harm: the sign-in list shows "Ravi" twice; nobody can tell them apart. A shared PIN blurs who did or approved something.
Steps: guide, "Your team": add two people with one PIN; add the same name twice. Package: people-rest / setup.

**8. "Your business" saves but stays "To do", and nothing says what is missing.**
Steps: enter only the TRN, Save. It stays "To do" until licence number and address are also filled; no field is marked as needed. Package: setup.

**9. A "paid" practice order stays on the kitchen screen** after practice ended. Details in day3.md, fault 9. Package: setup.

#### Unclear steps (seen on screen, smaller)
- Guide, "VAT and charges" says "What is added to your prices: VAT 5%". The default is prices **include** VAT and nothing is added. An owner may raise or lower prices for nothing. The full charges page says it correctly.
- "Tills and printers" offers only "Connect a screen"; printers are not mentioned.
- The published menu still shows the heading "Ready to publish. Worth a look".
- "Somebody is still practising" does not say who or on which screen.
- Dish library shows shisha items to a café with no shisha permit (adding one was not tried).
- Import has no column for sizes or milk; a "Variant" column is silently ignored.
- The sample menu has no sizes or milk choices, which a café needs on day one.
- "Stock and suppliers" shows "Done" only because library recipes made 9 ingredients with no stock or price.
- Sign-up asks for no phone number, so the seller console has only an email for a new customer.

#### Seller console
Both new companies appear: the one made before the seller account as "Not charged", the later one as "Trial" until 31/01/2027 (the owner sees the same date under Subscription). Customer page shows branch and last sale. The owner's Subscription page says no support contact is set (true on a fresh install).

#### Re-checked from the first audit
- E6 (password reset): **not fixed**.

#### Not played, and why
- Real printer, card machine, SMS or e-mail: none available.
- Pairing a screen and practise mode in Arabic (done in English only).
- Import of suppliers, stock, recipes, guests, staff; old-till comparison; licence questions: time went to the first-sale path.


---

## Day 6: full record
## Audit 2, day 6: the venue server loses the internet mid-service (stage-4, cfd884f)

### URGENT
Nothing new and urgent from the outage itself: no record was lost, doubled or renumbered. The urgent allergy faults of day1.md are the same code on a venue server.

### Day 6, outage
#### What was played (steps, screen or API)
Cloud on 4020, venue server on 4021, a cable (TCP proxy, 4029) between them; databases `mubinflow_w2_d6cloud` / `_d6venue`; script `day6/*.mjs`.
- Screen: connect the venue server, staff sign in on the venue, shift open, guest pays on the phone through the cloud, waiter opens table 2.
- Cable cut. Screen, on the venue: phone call window, booking, arrive, seat; guest on venue Wi-Fi orders with an allergy note; waiter order and allergy; kitchen; cash twice and card at the till; refund with manager PIN; blind count and close; Z report; new guest.
- API on the venue during the cut: waste, receive with supplier bill, expense, supplier order, manager PIN set.
- API on the cloud during the cut: price of Kunafa changed, guests added, opening an order at Marina (refused).
- Cable back. Every synced table compared row by row, then screens on both sides. A second short cut for "same new phone number on both sides".

#### Numbers (after reconnecting)
| Figure | Expected | Where read | Actual cloud / venue | Agrees |
|---|---|---|---|---|
| All synced tables, row by row (updated_at aside) | identical | both databases | 261 of 261 identical, no waiting rows, no conflicts | yes |
| Invoices, numbering | B1-000001..000004: 82, 164, 57, 56 | invoice list, DB | same on both, no gap | yes |
| Sales after the 22.00 refund | 337.00, net 320.96, VAT 16.04 | invoices, sales report, ledger, VAT box 1b | same (VAT return cloud only) | yes |
| Orders, bills, guests in report | 4 orders, 4 bills, 3 covers | home, sales report | same | yes |
| Shift 1 | 500 + 164 + 57 - 22 = 699.00; card 56 | blind count, Z on both | 699.00, no difference | yes |
| Stock | chicken 9.05 kg, rice 9.55, chickpeas 4.7, tahini 4.83, lemons 4.64, sugar 9.92 | stock page both | same | yes |
| Stock value | same on both | stock page | 629.71 / 629.71 (ledger 1400 632.56 until the 05:30 job, by design) | yes |
| Food cost + waste | 36.44 + 6.00 = 42.44 | ledger 5000 + 5100, profit | 42.44 | yes |
| Profit | 320.96 - 42.44 - 10.00 = 268.52 | cloud profit and home | 268.52 | yes |
| Ledger accounts | equal, balanced | both | identical: till 699.00, card 56.00, online 87.00, tips 5.00, VAT 16.04 out / 34.25 in, suppliers 708.75 | yes |
| VAT return Q1 | out 16.04, in 34.25 (685.00), -18.21 | cloud | as expected | yes |
| Same new phone number added on both sides | one guest | guests | one guest, identical | yes |
| Price changed in cloud during the cut | reaches the venue | tables | identical | yes |

#### What worked during the cut
Booking with the call window (phone system posting to the venue), seating, table-code ordering on the venue address, kitchen, cash, card, refund, invoice numbers, shift and Z, stock, receiving, waste. The venue shows "No internet. Keep working" (Arabic too). A guest coming through the cloud sees "We cannot take orders from phones right now. Please order with our staff." The cloud shows its last records with a banner and refuses changes to Marina. Profit and VAT pages on the venue say they are done in the cloud.

#### Faults, ordered by harm
**1. The guest page on the venue address still offers "Pay on your phone" with no internet (practice provider only reproduced).**
Harm: the guest gets a dead page, and the bill is then held "Guest is paying online" so the cashier cannot take the money until they press "Close their page".
Steps: cut the line; on `<venue>/t/<code>` order, Your table, Pay on your phone, Pay; then take payment for that table at the till.
Happened: browser error page; till: "Close their payment page to take the money another way" (expiry 30 minutes). Expected: no button while the venue is offline.
With Ziina or Stripe the code (payments/application/online.ts) would instead answer "The payment company did not answer" and hold nothing: read, not run.
Files: apps/web/src/pages/guest/order (bill), payments/application/online.ts. Package: guest-money or guest-rest.

The other day-1 faults seen again here: ready orders lose their table number once paid (day1 fault 7).

#### Noted, not counted as faults
- The same new number added on both sides: the venue had told the guest regular number 6911; after reconnecting it is 4945 (later change wins).
- Practice provider only: a guest on mobile data was sent to the cloud's practice payment page before the payment had arrived there ("Payment was not found"); a reload a little later worked. Real providers host their own page.
- A pay-out at the till needs a manager's PIN; the owner had none until one was set.

#### Not played, and why
- Real payment company, card terminal, printers, a real phone system or real phones on Wi-Fi.
- Campaigns, gift cards, transfers between branches, a second branch.
- A lost or replaced venue server and restore of the cloud (not part of an outage).
- Cloud and venue ran on one machine with one clock: clock drift between them was not tried.
