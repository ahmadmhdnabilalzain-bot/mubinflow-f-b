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

