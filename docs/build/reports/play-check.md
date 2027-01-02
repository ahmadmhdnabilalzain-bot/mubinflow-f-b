# Played-day faults reported corrected: tried

## Bakery, #303-#309, #320, #333, #358-#363, on claude/stage-5 c18e7652

Still holding: 303 (partly), 308 (partly), 320, 360, 307 (counter advance order). Gone: 304, 305, 306, 309, 333, 358, 359, 361, 362, 363.

## Replay of #303-#309, #320, #333, #358-#363 on c18e7652 (demo bakery, paired tills, production web build)

| # | verdict | what I did and saw | test and result |
| --- | --- | --- | --- |
| 303 | partly | Pay screen shows "Deposit held 50.00, then left 25.00"; taking it leaves 25.00. Part (30 then 45, 5.00 offered back), two tills at once (applied once), cut/lost answer (once), refund of collected bill (card 25 back, 50 returns to held, flagged) all right. BUT: Collect and pay, press "Exact amount" (one tap) takes 75.00 cash with the deposit still held: no warning; Deposits shows no "bill is paid" flag; counter unchanged. Orders "Full" (dep 75, paid 75 cash) and "Hole" (dep 50, paid 75). Cause: deposits.ts billsOf() uses referenceId = cake id, not the order id, so an unused cake deposit never counts as owed back | bakery.test.ts (#303) pass 12/12; does not cover paying without the deposit |
| 304 | gone | Deposit button lists this order only; "Another booking's deposit" needs a name search, then warns "Use another party's deposit?" | bakery.test.ts (#303) pass |
| 305 | gone | Required "Cake size": form asks, Save disabled until chosen; 2 kg = 370.00, deposit 300, collected. Order taken before the group: refused with a message, Edit fixes, collects | bakery.test.ts (#305) pass |
| 306 | gone | Guest ordered online for 5 Jan 15:00: listed in Advance orders "Ordered by phone and online" and in To make 5 Jan | bakery.test.ts (#306) pass |
| 307 | gone online, hole at counter | Online sourdough for 5 Jan charged 28.00 after "total for that time" notice; button still reads "Place the order · AED 19.60". Counter advance order for 5 Jan (after 20:00) still estimates 19.60 and refuses a 25.00 deposit as "more than the order costs" (list 28.00) | bakery.test.ts (#307) pass |
| 308 | partly | 80 on a 75.00 box refused. Hole: take 60 on a box, Edit to one sourdough: saved, "About 19.60 · deposit 60.00" | bakery.test.ts (#308) pass; no edit case |
| 309 | gone | Payments total +25.00 on 25 card + 50 deposit; whole day's total 1,140.00 matches rows to the fil; Rami drawer should be 920.00 = hand figure | no test found naming it |
| 320 | still there | Card refund (and card deposit give-back) as cashier: PIN, "Done on the terminal", PIN again. Closed it and reloaded: nothing recorded, no reminder on till | payments.spec.ts refund journey passes (signed in as owner, so no PIN); none covers this |
| 333 | gone | Curbside and Drive-thru: same-tick double, dblclick, 150 ms, Enter twice, lost answer + retry: one order each | ordering.spec.ts "pressing Start the order twice" pass |
| 358 | gone | Made and not-made orders collected and paid: no kitchen ticket; kitchen screen "Nothing to make" | bakery.test.ts (#358) pass |
| 359 | gone | Call off asks, says 50.00 owed; bell says it; line cut: message, nothing done. Deposits row itself carries no "owed" flag and is not in the "N deposits to give back" count | bakery.test.ts (#359), segments.spec.ts pass |
| 360 | still there | Browser offline, Save order (cash deposit): spins, no message; closing panel does not cancel, sent on reconnect (OffA appeared). Refused on reconnect (answered 409): no message, order gone. Dropped request with browser online: message shown; lost answer + retry: one order | none |
| 361 | gone | Paired cashier till has "Advance orders" in the header | none |
| 362 | gone | Record waste, Sourdough 3, Expired (no recipe): one line, AED 0.00; lost answer + retry not doubled (owner only tried) | none naming it; stock.test.ts passes |
| 363 | gone | Arabic card "2027/01/05 · 22:00", note reads in order; To make too. Printed To make does not say which day it is for | none |

Other: e2e/payments.spec.ts:1329 "a table pays in two bills" (ar) fails twice: test waits for link /^التالية/, screen says "التالي:".
Runs: bakery.test.ts 12/12; stock.test.ts + ordering 374/374; e2e segments/ordering selected 3/3; payments.spec.ts 56 pass, 1 fail (above).
