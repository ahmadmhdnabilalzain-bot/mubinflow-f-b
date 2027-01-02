# Audit 5: four walk-throughs as people who have never seen the system

2 January 2027, `claude/stage-5` at 20bdb19d, production web build. The server ran in development mode: production mode refuses the local database password and the test payment and terminal providers. Set-up was done by API or the demo seed; each part was then played on screens. Only reproduced faults are listed. Looks are out of scope.

## Most serious first

| # | Fault | Walk | Module | State |
| --- | --- | --- | --- | --- |
| 1 | An allergy declared after ordering shows on the guest's phone but never reaches the kitchen or waiter | guest | ordering | open |
| 2 | With a connected card terminal, "Approved" tapped while the machine is working records the money even when it then declines; nothing is flagged | waiter | payments | open |
| 3 | A table's minimum spend is not asked for at the till, and cannot be charged after closing hour | bar | nightlife, payments | open |
| 4 | A "Free" discount with a manager's PIN ignores the comp limit and is missing from "Given away" | bar | nightlife, ordering | open |
| 5 | A send whose answer is lost, then a page reload, orders and bills twice | guest | ordering | open |
| 6 | A new year never starts: last year's income and expenses stay in the accounts | accountant | ledger | open |
| 7 | Typed card holds: nobody is told to take or release the money on the terminal | bar | nightlife | open |
| 8 | A terminal decline shows no message | waiter | payments | open |
| 9 | Split by item shows same-named dishes as identical buttons; split by seat names no seat | waiter | ordering | open |
| 10 | An unsure card payment is not marked on the table or the bill list | waiter | ordering, payments | open |
| 11 | A set meal shows the guest no "Contains" line; the kitchen marks the set's latte as containing gluten | guest | ordering, catalog | open |
| 12 | A bar tab on a table with a minimum gets none, and the table reads "Free" | bar | nightlife | open |
| 13 | The owner approves a discount on the phone without seeing the item or amount | bar | identity, ordering | open |
| 14 | "Reverse this entry" posts on one tap, dated today, though the entry's month is open | accountant | ledger | open |
| 15 | Cancelling a bank-matched expense warns of nothing and the line stays "Matched"; "In the books only" has no list | accountant | ledger | open |
| 16 | Money counted after closing hour leaves Friday's night with no sales; tabs left open are mentioned nowhere; the day report lists an unpaid walk-out under money taken | bar | nightlife, payments | open |
| 17 | A manager on the floor sees no approval request on the till screens | waiter | identity, ordering | open |
| 18 | The delivery-app order window covers the payment and kitchen screens | waiter | channels | open |
| 19 | "Move table" joins the tables unless the current one is untapped first | waiter | ordering | open |
| 20 | Statements and exports to hand over name no company or period; no accrued-expenses account | accountant | ledger, tax | open |
| 21 | The guest is not told the service charge or fee rate before ordering | guest | ordering | **fixed** here, with a test |
| 22 | The guest's receipt does not add up when a tip was given | guest | ordering | **fixed** here, with a test |

Smaller ones are in the records below.

**Earlier fault re-checked:** audit 3 fault 30 (supplier price credit leaves stock cost high) is fixed: stock and account 1400 both read 1,050.00. On stock already partly used they differ until the 05:30 job.

**What held:** every total checked in the four walks matched to the fil (split bills, drawer, December and Q4 statements, VAT return); a closed December could not be changed.

## The branch

| Commit | Unit and database tests | Browser tests |
| --- | --- | --- |
| 20bdb19d | 12 of 3006 failed: 3 "money of a random day" seeds (drawer 10 fils off, a refund differing from what it announced), 4 unlisted payment addresses, 1 missing text; 7 sync tests for lack of database connections on this machine | 315 passed, 1 failed (translations) |
| 441dd3db | the first three groups pass | not run |
| abc60474 | 10 web text tests fail (help for `settings/ai`, and the new Arabic word rules on newly joined texts) | guest ordering and translations: 12 passed |


---

### Walk-through: a guest at the table with a phone (2)

Copy w3 at 20bdb19d, its production build (`apps/web/dist`) served by `apps/api/src/main.ts` on :4030, own database reset first. 2 January 2027, about 14:50 Dubai. Server in **development** mode: production mode refuses this copy's default database password and never offers the practice payment company.

#### What was done
- Set up by API and fixtures (not through screens): company with TRN, menu (`menu-fixture`), tables (`floor-fixture`), practice payment company, 10% service charge and 7% municipality fee, ordering mode "pay" (changed after the first order).
- Guest phones through the screens, Chromium with touch, 360 x 740, English and Arabic: declare an allergy as a first-time guest, order, second order, reload with a basket, lose the connection while sending and while calling, lose the server's answer to a send, call the waiter, ask for the bill, pay a share online with a tip, leave the payment page and come back, receipt; two phones on one table (T1, T2), "My dishes".
- Staff through the screens (owner's sign-in, desktop): tables, order, bill, kitchen, opening a shift, taking the rest in cash while a phone had the payment page open.

What held up: no page scrolled sideways; double tap on Send ordered once; the cashier saw "Guest is paying online", closed that page, and the old page then said nothing was taken; money agreed (below); food paid before it was ready still showed its table.

#### Faults, most serious first

**1. An allergy declared after ordering never reaches the kitchen or the waiter, and the phone says it is recorded.**
- Harm: safety. An allergic guest is served the allergen, believing the venue knows.
- Steps: scan T3, order a Margherita (Contains: Gluten, Milk), send. Then tap "I have an allergy", choose Gluten, tick "Yes, use this to prepare my food", Done.
- Happened: the button now reads "Allergic to: Gluten". The kitchen ticket for T3 has no allergy banner and plain "Start"; the waiter's order shows nothing. No call, no warning. Expected: staff are told at once, or the phone says plainly that the order already sent was not covered and to call the waiter.
- Why: the choice is kept on the phone only and travels with the next order, if there is one.
- Files: `apps/web/src/pages/guest/order/my-allergies.tsx`, `app.tsx:415`, ordering guest application. Module: ordering.
- Small fix: partly. A warning after Done when an order exists is small (`my-allergies.tsx`). Sending it to the open order needs a guest endpoint.

**2. Lost answer plus a reload orders the same thing twice.**
- Harm: food made and billed twice (28.26 became 56.49).
- Steps: Arabic phone on T2, put one latte in the basket, send. The request reaches the server but the answer does not reach the phone (reproduced by dropping only the response). The phone says "No connection. Nothing is confirmed until you see it here." Reload, as a guest would. The basket still says "Not sent yet"; send it.
- Happened: two lattes on the bill, two kitchen tickets. Expected: the second send is recognised, or the basket is emptied because the order is there. Before resending, "Your table" did list the latte, but nothing on the basket says so.
- Why: the key that stops double orders lives in the page's memory and is new after a reload, while the basket is kept.
- Files: `apps/web/src/pages/guest/order/checkout.tsx` (about line 150, `useRef` key), `cart.ts`. Module: ordering (guest app).
- By reading the code only, not played: the key also changes if the guest adds a dish after the failed send.
- Small fix: yes, keep the key and what was sent with the stored basket.

**3. A set meal shows no allergens to the guest.**
- Harm: a guest who has not declared anything (or is ordering for somebody) sees no "Contains" line for a Lunch set made of a pizza with gluten and milk and a latte with milk.
- Steps: scan a table, look at "Lunch set" on the menu, open it (English and Arabic).
- Happened: no "Contains" on the card or in the sheet. A guest who declared Gluten is warned inside the sheet. Expected: the allergens of what is chosen are listed, as for single dishes.
- Caveat: the set came from the test fixture, with no allergens typed on the set itself. I did not check whether the menu screens make an owner type them again.
- Files: `apps/api/src/modules/ordering/application/guest/menu.ts` (`allergens: i.allergens`), `apps/web/src/pages/guest/order/item-sheet.tsx:203`, `menu.tsx:77`. Module: ordering / catalog.
- Small fix: yes, add up the step choices in the guest sheet.

**4. The guest is no longer told the rate of the service charge or municipality fee before ordering.**
- Harm: money and consumer complaints. Dishes show 45.00 and 20.00; the button says 76.50; the only note is "Service charge · Municipality fee · Prices include 5% VAT". The menu page says nothing at all.
- Steps: put two dishes in the basket, open "See your order".
- Expected: "10% service charge is added", "7% municipality fee is added", as it read before commit b86952de. That commit reused the two texts as row labels and dropped `{percent}`; the code still passes it.
- Files: `apps/web/src/shared/i18n/locales/guest/{en,ar}.json` (`charge.service`, `charge.municipality`; `ar.json` from the same commit not opened, the Arabic screen shows the same bare names), `pages/guest/order/checkout.tsx:139-146`. Module: ordering.
- Small fix: yes, separate keys for the notice and the row labels.

**5. The guest's receipt does not add up when a tip was given.**
- Harm: looks like an overcharge. Total 145.98, "Paid 1 AED 77.98", "Paid 2 AED 73.00" (150.98 together). The 5.00 tip is nowhere named.
- Steps: pay a share on the phone with a tip of 5, let the waiter take the rest in cash, open "Receipt B1-000001".
- Expected: a "Tip" line, or payments without the tip.
- Files: `apps/web/src/pages/guest/order/receipt.tsx` (`p.amountFils + p.tipFils`). Module: ordering (guest app).
- Small fix: yes.

**6. The kitchen says a latte contains gluten.**
- Harm: false allergy text teaches cooks to distrust the real one.
- Steps: declare Peanuts and Gluten, order "Lunch set" with Latte, "Order it anyway", send.
- Happened: the ticket shows "Contains gluten, confirmed by Guest" under the set's Margherita and also under its Latte (Contains: Milk). Expected: only under the part that has it.
- Files: `apps/api/src/modules/ordering/application/lines.ts` (about 190) and the kitchen ticket. Module: ordering. Small fix: yes, probably there (cause not traced).

**7. Smaller, reproduced.**
- Order button greyed with no visible reason: at 360 x 740 the "This contains Gluten... Order it anyway" box is below the fold of the dish sheet (`item-sheet.tsx`). Small fix: yes, put it in the footer.
- The red "No connection" message stays in the basket after the connection is back, until the next tap on Send (`checkout.tsx`). Small fix: yes.
- The "Table T1: bill, paying cash" call stays after the bill is paid, until "Done". Already in audit 3 (day 4, small points); still happens.
- A second phone at a table with an allergy is asked "I know about the allergy. Send it." without being told which allergy. It may be deliberate (privacy); the guest cannot judge it.

#### Checked figures
| What | Expected | Seen | Agree |
| --- | --- | --- | --- |
| Margherita + latte with charges | 65 x 1.1 x 1.07 = 76.5 | 76.50 basket, phone, till | yes |
| Plus lunch set | 145.95 (rows 124.00 + 11.81 + 9.09 + 1.05) | 145.95 on both phones, tables, bill | yes |
| Half share, tip 5 | 72.98 + 5.00 | 77.98 charged; 72.98 counted to the bill | yes |
| Rest in cash | 72.97 rounded to 73.00 | 73.00; bill 145.98 with rounding 0.03 | yes |
| Receipt B1-000001 | total 145.98 | total right; "Paid" rows sum to 150.98 | no (fault 5) |
| T2 "My dishes" then the rest | 56.50 + 52.96 = 109.46 | receipt B1-000002, 109.46 | yes |

#### Not played
- Production mode; a real payment company, card terminal or printer; real mobile browsers (Safari, Android).
- A known guest signing in by code; daily code and "staff open the table" checks; order-and-pay-first mode.
- Declining on the payment page; paying "An amount"; sending the receipt by SMS or email; rating.
- Staff screens in Arabic and on a phone; a separate waiter or cashier account.
- Merging or moving tables during a guest's visit.


---

### Walk-through: a waiter's first evening (Arabic, phone 390x844 with touch)

#### What was done
Production web build, real server (:4020) and bridge, working copy w2. The server ran in **development mode**: production mode refuses the repository's database password and the test card terminal. Set-up not through screens: `pnpm seed` (demo restaurant, 22 tables, Arabic names); by API the pairing codes, a test card terminal and bridge, and later "terminal: connected". No product code changed; servers stopped.

Through the screens: pair the phone, wrong PIN then PIN sign-in as a waiter; seat 4 with peanut and milk allergy; order by seat and course with modifiers and a note; refuse one allergen dish; hold and fire mains; void after sending (manager approves from her own phone), second void with manager PIN (wrong PIN tried first); join tables, move a table, move a dish onto the allergy table; split by seat, by item with a shared dish, evenly in three; manual card declined and left unsure, then recovered; connected terminal declined and unsure; cash with change; cancel a table opened by mistake; open a drawer, close it with a blind count. Kitchen screen and manager phone were second browsers. Scripts and screenshots: `a6/waiter/`.

#### Faults, most serious first

**1. "Approved" tapped while the card machine is still working books the money even when the machine then declines** (reproduced twice)
- Harm: bill shows paid, no money taken, nothing flagged (no doubt, no message). Found only at card reconciliation.
- Steps: card terminal set to connected. Table > الحساب > استلام الدفع > مبلغ آخر 20.51 (the test terminal declines amounts ending .51) > بطاقة > tap تمت الموافقة before the machine answers.
- Happened: job `terminal_sale` outcome `declined`, payment 20.51 recorded as paid; same again with 10.51. Expected: no manual "approved" while the machine has the amount (or it needs a manager), and a later "declined" raises a payment in doubt.
- The screen invites it: while sending it says "أدخل المبلغ على جهاز البطاقات ثم اختر ما ظهر عليه" (key the amount into the machine, then choose) and shows "إرسال إلى الجهاز" although it was already sent. A waiter who obeys could also charge the card twice (read from the text, not reproduced).
- Files: `apps/api/src/modules/payments/application/card.ts` `cardResult` (`if (await findPayment(ctx, id)) return` drops the machine's later "declined"); `apps/web/src/features/payments/attempt-card.tsx` (manual buttons and text ignore `connected`). The test terminal stands in for a real one; the code path is the same.
- Module: payments. Small fix: yes (both places).

**2. A decline from the connected terminal is silent** (twice)
- Harm: the waiter gets no "declined"; the waiting box just disappears, and he can walk off thinking it went through.
- Steps: as above with 20.51, touch nothing.
- Happened: after about 2 s the box vanishes, no message or toast. Expected: "Card declined, 20.51 not taken".
- Files: `pages/pos/pay/page.tsx`, `features/payments/attempt-card.tsx`. Module: payments. Small fix: yes.
- Related, small: "اسأل جهاز البطاقات" that still gets no answer also says nothing.

**3. Split by item shows identical dishes as identical buttons** (once, screenshot `50-items2`)
- Harm: guests get the wrong price on their bill. Two "1× برجر بالم" (64.00 seat 1 with cheddar; 58.00 seat 2 well done) show no price, seat or modifiers.
- Steps: order two of one dish with different options > الحساب > حسب الأصناف.
- Files: `apps/web/src/features/ordering/split-bill.tsx`. Module: ordering. Small fix: yes.

**4. Split by seat does not say which bill is which seat**
- Harm: the waiter hands guests the wrong bill. Bills are headed "الفاتورة 2" and "الفاتورة 3" (no bill 1, no seat); after other splits "1, 4, 5". The pay screen names no bill at all.
- Steps: two seats with dishes > الحساب > حسب المقعد.
- Files: `features/ordering/bill-dialog.tsx`. Module: ordering. Small fix: yes.

**5. Nothing on the table or the bill list says a card payment is unsure**
- Harm: a payment in doubt is forgotten, or a colleague tells the guest the bill is unpaid. The table reads "تم الطلب 174.00" and the bill list offers "استلام الدفع" as usual; only the pay screen shows it (and it does block charging the held amount again).
- Steps: pay by card > غير متأكد > go to tables, open the table, الحساب.
- Files: `bill-dialog.tsx`, tables page. Module: ordering/payments. Small fix: yes.

**6. A manager on the floor does not see the waiter's approval request**
- Harm: "اطلب من المدير على هاتفه" waits (5 minutes) while the manager, signed in on her paired phone, sees no badge or message. It is on `/approvals` (a back office page with no link from the till screens) and in the office bell; otherwise it relies on push being allowed (not tested).
- Steps: waiter voids a sent dish > ask on their phone; manager stays on the tables screen.
- Module: identity/ordering (till header). Small fix: yes (badge or link in `pos-header.tsx`).

**7. The delivery-app order window covers whatever staff are doing**
- Harm: a modal with Accept/Reject opens over the waiter's payment screen, the shift page and the kitchen's tickets (cook sign-in), and returns after every reload or sign-in even after "لاحقاً". Dish names in it are English in Arabic.
- Steps: leave a Talabat order unanswered; open the pay screen or kitchen screen.
- Module: channels. Small fix: yes (a strip instead of a window; remember "later").

**8. "Move table" joins tables unless you first untap the current one**
- Harm: guests moving 6 > 7: tap 7, "نقل إلى هنا" and the order becomes "6 + 7", leaving 6 occupied. The text does say several tables join them, but the button says "move here".
- Steps: table > المزيد > نقل الطاولة أو ضمها > tap 7 > نقل إلى هنا.
- Files: `features/ordering/order-dialogs.tsx` `TablesForm`. Module: ordering. Small fix: yes.

**Small**
- Cooking doneness offers "on the side": choosing "استواء متوسط" adds a button "استواء متوسط على جنب" (`item-sheet.tsx` or demo option data). Also "شيدر على جنب", which is sensible.
- Kitchen tickets and the shift header show "Rahul Nair" in Latin letters although the sign-in list shows the Arabic name.

#### Checked figures
| What | Expected | Screen | OK |
| --- | --- | --- | --- |
| Table 6: 32+95+28+58+12 | 225.00 | 225.00 | yes |
| Less voided tea | 213.00 | 213.00 | yes |
| After moving the burger: 9 / 5 | 155.00 / 210.00 | same | yes |
| Less voided kunafa | 174.00 | 174.00 | yes |
| Split by seat | 92 + 82 = 174 | same | yes |
| By item, lemon mint shared | 58 + 40 + 76 = 174 | same | yes |
| Even in three of 155 | 51.67 + 51.67 + 51.66 | same, three invoices B1-001627 to 629 | yes |
| 58.00 confirmed after doubt, rest by card with 10 tip | 116 left, 126 on the card | same, B1-001626 | yes |
| Cash 12.00 with 20.00 | change 8.00 | 8.00 | yes |
| Drawer: float 100 + cash 12, blind count | 112.00, exact | 112.00, exact; next opening says 112.00 left | yes |

Worked well: Arabic and right-to-left kept throughout; allergy warnings at item, move and kitchen ("I saw it, start"); hold and fire by course; voids need a manager, own PIN refused; declaring a doubtful card charged or not needs a manager; the basket and a waiting card survive leaving or reloading; "food ready" shows on the table.

#### Not played
A real card machine, printer or phone; production mode; push notifications and sound; venue server or lost connection; gift card, room, house account, staff meal; refunds; the printed bill and receipt pages; QR guest orders; handing a table to a colleague; discounts.


---

### Walk-through: a bar owner on a Friday night (phone and till), and audit-3 fault 30

#### What was done

- Working copy `a6/w5`, production web build served by the real server on :4050. The server ran in **development mode**: production mode refused this copy's local database password, and I did not change the shared database. No product code or git changes; servers stopped.
- Set up by API or directly in the database: sign-up (Dubai lounge and nightclub, closing hour 3, no TRN so no VAT), test menu, tables, manager Sara, cashier Omar, a till pairing code.
- Through the screens: till pairing and PIN sign-in, night and table minimums, shift, tabs with and without a card hold, ID checks, VIP table, comps (PIN at the till, and approval from the owner's phone), comp limit, licence hours, payment after closing hour, blind count and close, owner's home, notices, night profit, day report, discounts report, walk-outs, supplier bills and credits, stock and books.
- Server and browser clocks were shifted (Fri 8 Jan 18:00 to Sun 10 Jan 20:00, Dubai). Times stamped by the database stayed real, so I report nothing about notice times or "till silent" notices.
- Owner on a 390 px touch phone; till and back-office stock work on a 1280 px screen. English only.
- None of these is in audit-3.md or audit-4.md.

#### Faults, most serious first

**1. A table's minimum spend is not enforced at the till, and after closing hour it cannot be charged at all**
- Harm: money lost. A minimum set to "Charge the difference (a manager may let it go)" is let go by any cashier, without noticing.
- Steps: Night settings rule as above. Owner: Nights > Friday > VIP tables, T2 300 per person. Till: VIP tables > T2 > Keep this table (4 guests) > They have arrived; send a bottle and 2 mojitos (910 of 1,200). At 03:20 (closing 3:00): Till > Bills to pay > T2 > Exact amount.
- Happened: the payment screen shows 910.00 and nothing about the minimum. Paid, no manager. The VIP screen says "There is no published night tonight", so the shortfall button is gone while the table is still unpaid. The owner gets "Layla left below the minimum spend" afterwards, with no amount.
- Expected: the payment screen shows "290.00 below the minimum" and charges it or asks a manager; a seated table stays reachable until it is paid.
- Files: `apps/api/src/modules/nightlife/application/vip.ts`, `listeners.ts` (about line 82), payment screen `pos/pay`; `locales/nightlife/en.json` `notice.shortfall`.
- Module: nightlife, payments. Small fix: no (the amount in the notice: yes).

**2. A "Free" discount with a manager's PIN ignores the comp limit and is missing from "Given away"**
- Harm: the owner's nightly limit on free drinks does not hold, and the night report says nothing was given.
- Steps: Night settings > "Each manager may give away per night" 200. As Omar: tab with a bottle > Order screen > tap the line > Discount > Free > "Manager's gift" > Sara's PIN. Then sign in as Sara > Bar tabs > the other bottle > Comp.
- Happened: the 800.00 bottle went free with the PIN. Straight after, the bar said "You can still give away AED 200.00 tonight" and refused the second bottle. Nights > Friday > Profit: "Given away AED 0.00", although 910.00 had been given that night.
- Expected: one limit and one total for everything a manager gives free; each shows who gave it.
- Also: the discounts report lists these only once the bill is invoiced, dated then (next morning 10:00 for a Friday comp).
- Files: `apps/api/src/modules/nightlife/application/comps.ts` (`giveComp`), `report.ts` (reads only `nightlife.comp`), ordering discounts.
- Module: nightlife, ordering. Small fix: no.

**3. With card holds typed from the terminal (the default), nobody is told to take or release the money**
- Harm: the bar's books say money was taken that may never be; a guest's card can stay blocked.
- Steps: New tab, hold 300, type the terminal's code; add a bottle (800); Left without paying > manager PIN. Second case: a tab holding 500 with everything comped > Pay > "Close, nothing to pay".
- Happened: first case shows "Walk-out: AED 500.00 owed", and the 300 counts as taken. Neither the confirm text ("What the card holds is taken") nor the result says to complete the pre-authorisation on the terminal. Second case: the app marks the hold released and shows only "Paid".
- Expected: "Take AED 300.00 on the card terminal now (code B777)" and "Release AED 500.00 on the terminal (code A12345)", confirmed by staff.
- Files: `apps/api/src/modules/nightlife/infrastructure/card-hold.ts` (manual capture and release do nothing), `apps/web/src/pages/pos/bar/page.tsx`, payment screen.
- Module: nightlife. Small fix: yes, the two prompts.

**4. A bar tab on a table with a minimum spend gets no minimum, and the table still shows "Free"**
- Harm: the table can be used without its 1,000 minimum, and may be given to someone else.
- Steps: set T1 minimum 1,000. Bar tabs > New tab > Table T1 > Open; add drinks. VIP tables > T1.
- Happened: the tab shows no minimum; T1 reads "Free, Minimum AED 1,000.00, Keep this table".
- Expected: opening a tab on that table applies or asks about the minimum, and the table shows occupied.
- Files: `apps/api/src/modules/nightlife/application/tabs.ts`, `vip.ts`.
- Module: nightlife. Small fix: no.

**5. The owner approves a discount on the phone without seeing what it is**
- Harm: one tap can give away a bottle when the owner thinks it is a coffee.
- Steps: till, cashier, line > Discount > Free > reason > "Ask a manager on their phone". Owner: bell > "Omar asks for your approval".
- Happened: the card says "Give discounts up to the manager limit, Omar · T1 · #1 · 11:30 PM", Approve / Refuse. No item, amount or reason.
- Expected: "Free: 1 x Mojito, AED 55.00, Making up for a problem".
- Files: `apps/web/src/pages/console/approvals/page.tsx`, the `what` sent with `/identity/approval-requests` (`apps/web/src/shared/api/hooks.ts`).
- Module: identity, ordering. Small fix: yes.

**6. Friday night's money counted after 3:00 leaves Friday empty**
- Harm: the owner opens Friday and sees a night with no sales.
- Steps: bottles served Friday evening; one table paid at 03:20, one tab settled Saturday 10:00. Nights > Friday > Profit. Money > Shifts and drawers, From and To 8 Jan > Day report.
- Happened: Friday "Net sales AED 0.00", while its "Walk-outs unpaid" shows 1,655.00. Friday's day report says "Money taken: Nothing yet" and, just below, "Cash sales AED 910.00". Saturday shows 2,565.00, and the home page calls it "Sales today".
- Expected: a bill belongs to the night it was served, or Friday says "2,565.00 from this night was paid later".
- Files: `apps/api/src/modules/nightlife/application/report.ts` (sales by invoice day, walk-outs by opening day), payments day report.
- Module: nightlife, payments, insights. Small fix: no (owner's rule to decide; related to audit-3 fault 34).

**7. Tabs left open at closing are mentioned nowhere**
- Harm: unpaid bills and held cards are forgotten.
- Steps: leave two tabs open (one 1,655.00 without a card, one holding 500) and a table unpaid; My shift > Close shift > count > Close.
- Happened: no word about them in the count, the confirmation, or the next morning's home page or notices. Home shows only "Tables open now 1 / 2 orders, AED 1,655.00". Bar tabs show no opening day or time.
- Expected: "2 tabs still open, AED 1,655.00, AED 500.00 held" at closing and on the owner's phone.
- Files: `apps/web/src/pages/pos/shift`, `pos/bar/page.tsx`, home.
- Module: payments, nightlife. Small fix: yes (a warning at close; the opening time on each tab).

**8. The day report lists an unpaid walk-out under "Money taken"**
- Harm: 1,655.00 nobody paid reads as takings.
- Steps: Left without paying on a tab without a card; Money > Shifts and drawers > Day report.
- Happened: "Money taken: Cash (1) 910.00, House account (1) 1,655.00".
- Expected: owed amounts listed apart, as "Left without paying".
- Module: payments. Small fix: yes, day report view.

**9. A price credit on goods already partly used leaves the books wrong until 05:30** (minor)
- Steps: bill 10 L rum at 1,900 (should be 1,000) into stock; record 5 L waste; credit 900 plus VAT, nothing sent back.
- Happened: stock page 1,575.00, account 1400 1,102.50. After the 05:30 job both read 1,575.00, but Waste stays at 997.50, offset by "Changes in what stock is worth -472.50".
- Expected: books and stock agree at once. The end total is right.
- Module: stock, ledger. Small fix: no.

**10. "Minimum spend" is hard to find** (minor)
- "Find a page" with "minimum" answers "No page with this name". It is set at Nights > a night > VIP tables, so it needs a night planned first.
- Module: nightlife, menu search. Small fix: yes, a search word.

#### Checked figures

| Figure | Expected | Read | Agrees |
|---|---|---|---|
| T2 spend against minimum on the order screen | 0 of 1,200 (4 x 300) | same | yes |
| Comp with PIN, 2 mojitos | 110.00 off | discounts report 110.00, "Nadia, Sara" | yes |
| Blind count: 500 float + 910 cash | 1,410.00 | "Exactly right" | yes |
| Licence hours 12:00 to 03:00, drink at 03:20 | refused | "Outside the licensed hours" | yes |
| Sales after table and walk-out | 910 + 1,655 = 2,565 | home, accounts, trial balance | yes (dated Saturday, fault 6) |
| Given away Friday | 910.00 | night profit 0.00 | **no (fault 2)** |
| Trial balance | balanced | every reading | yes |
| **Fault 30:** bill 1,900 + 95 VAT, credit 900 + 45, no goods back | stock and account 1400 at 1,050.00; owed 1,050.00 | stock 1,050.00 (105.00 a litre), 1400 1,050.00, 2000 1,050.00 | **yes, fixed** |
| Same, after the 05:30 job | stays 1,050.00 for that ingredient | stays (total with the second ingredient 1,575.00) | yes |

The 5 percent VAT is part of cost here because the company has no TRN.

"Last orders": with no licence hours set, drinks can be added after closing hour; once the owner sets them on Compliance > Alcohol and shisha, the bar refuses.

#### Not played

- Arabic; a phone-sized till; printing and Excel.
- A connected or practice card terminal; holding more; a card-paid tab.
- Door, cover, wristbands, drink tokens, shisha, cloakroom, deposits, collecting or writing off the walk-out debt.
- Production mode; a venue server or offline running.
- A price credit on goods partly sold through a recipe (only waste was tried).


---

### Walk-through: an accountant closes December 2027

#### What was done
- Copy w4, production web build served by apps/api/src/main.ts. Server ran in development mode: production mode refuses the local database role password, which all working copies share. Server and browser clocks shifted with a preload script. Database `pnpm db:reset` first.
- Set-up by API: company with TRN, one branch, menu and tables (e2e/support/venue.ts), supplier. Trading by API, October to December: 16 sales days, one refund, rent, electricity, three supplier bills, one supplier payment, two card payouts, cash banked, owner's money as journal entries; two sales days and rent in January.
- On screens: owner added the accountant under Settings > People (role Accountant, owner types email and password). As the accountant, desktop, English: month end; late bill dated 28 Dec entered 8 Jan; bank statement import, matching, bank charge recorded; new account and three accruals; profit and loss, balance sheet, trial balance, cash flow, month report, corporate tax; journal, statement, VAT and invoice Excel, export file, audit file; VAT return Q4 filed and payment recorded; books closed; then tries to change December.
- No product code changed, no git writes. Server stopped. Scripts, files and screenshots: a6/acc/.

**Result:** every December and Q4 total matched my own figures to the fil. December could not be changed: after every attempt its statements were identical.

#### Faults, most serious first

**1. A new year never starts: last year's income and expenses stay in the accounts**
- Harm: the January trial balance shows last year's rent and sales as this year's. Retained earnings stay empty. The accountant cannot hand over a 2028 trial balance or balance sheet without re-working them.
- Steps: Money > Accounts > Trial balance, From 1 Jan 2028, To 8 Jan 2028. Then Balance sheet.
- Happened: Rent 40,000.00 and Food sales 47,399.91 (January's own: 10,000.00 and 514.28). "Profit so far" -1,751.09 includes 2027's -665.37. "Profit kept from earlier years" (3100) never appears.
- Expected: income and expense accounts start at zero on 1 January; earlier years' result shown as profit kept from earlier years.
- Files: apps/api/src/modules/ledger/application/reports.ts `statements` (`trialBalance` and `earningsFils` are built from all time). Module: ledger.
- Small fix: yes, there: split the result at 1 January of the year of `to` (assumes a calendar year, as the corporate tax paper does).

**2. "Reverse this entry" acts on one tap, with no question and no date**
- Harm: a wrong entry found at month end cannot be corrected inside its month, even while that month is open; a stray tap posts a reversal that stays in the journal.
- Steps (3 Feb 2028, January open): Accounts > Journal > Manual entry dated 31 Jan 2028, 700.00; open it; "Reverse this entry".
- Happened: the reversal is posted at once, dated 3 Feb. January still carries the 700.00.
- Expected: a confirmation that asks for the date, offering the entry's own date when it is open.
- Files: apps/web/src/features/ledger/books.tsx (`body: { date: todayDate() }`). The server already takes a date. Module: ledger.
- Small fix: yes.

**3. Cancelling an expense that the bank statement already confirmed says nothing**
- Harm: the books put 945.00 back in the bank although the statement shows it left. The statement line still reads "Matched".
- Steps: import a statement, match the DEWA 945.00 line; Money > Expenses > Cancel on that expense > Cancel.
- Happened: no warning; Bank page still shows the line "Matched"; only the total "In the books only" grows.
- Expected: a warning that it is matched to a bank line, and the line opened again.
- Files: apps/api/src/modules/ledger/application/expenses.ts (cancel), bank.ts. Module: ledger.
- Small fix: yes.

**4. Bank page shows "In the books only AED 434.43" but not what it is made of**
- Harm: no bank reconciliation can be handed over; the accountant must work out from the journal which entries have not reached the bank.
- Steps: after fault 3 and after recording the VAT payment, Money > Bank.
- Happened: a figure only (here 945.00 - 510.57); no list, nothing to open, Excel and Print cover statement lines.
- Expected: the unmatched book entries listed under the figure.
- Files: apps/web/src/pages/console/bank, apps/api/src/modules/ledger/application/bank.ts. Module: ledger.
- Small fix: no (needs the list from the server).

**5. Papers and Excel files to hand over do not say whose they are or for which period** (audit 4 fault A3, still happens; also the following)
- Harm: "Profit and loss.xlsx" for December and for January look alike. Printed statements can be filed under the wrong company or month.
- Steps: Accounts > Trial balance > Print; Accounts > Profit and loss > Excel; Corporate tax > Print.
- Happened: printed pages are headed "Accounts" only, with no statement name, company or TRN (the period shows only as the two date boxes; VAT return print has no period at all). Excel holds only Section, Account, Amount; file names carry no period. Month report has the period but no company or TRN.
- Expected: company, TRN, statement name and period on each page and sheet.
- Files: apps/web/src/pages/console/accounts/page.tsx, apps/web/src/features/ledger/books.tsx, print/month-report, console/vat. Module: ledger, tax, web.
- Small fix: yes.

**6. No place for accruals**
- Harm: the chart has no "Accrued expenses" account and month end says "Ready to close" without asking about costs not yet billed. An accountant can add the account (done here: 2050); an owner closing alone will not accrue.
- Steps: Accounts > Journal > Manual entry, look for an accruals account.
- Expected: a standard account for accrued expenses.
- Files: apps/api/src/modules/ledger/domain/chart.ts. Module: ledger.
- Small fix: yes.

**7. Smaller things met while handing over**
- Journal has no date filter: December is reached by "Older" page by page.
- Corporate tax opens on the current year (2028 when closing 2027 in January) and has no Excel.
- Export tab starts on the current month, not the From and To just used for the statements.
- The VAT entry reads "VAT of the return to 2027-12-31" (raw date).
- Files: features/ledger/books.tsx, pages/console/accounts/page.tsx. Module: ledger. Small fix: yes.

#### Checked figures
Own figures worked out from the prices (per invoice VAT = gross x 5/105, rounded to the fil). All as shown on screen; Excel statements agree.

| Figure | Mine | Shown |
| --- | --- | --- |
| Q4 sales net / output VAT (box 1b) | 46,885.63 / 2,344.37 | same (screen, VAT Excel, audit file) |
| Box 9 / input VAT | 36,676.00 / 1,833.80 | same, incl. late bill and payout fees |
| VAT to pay; payment | 510.57 | same; paid |
| Dec sales after refund, gross | 47,610.00 | 47,610.00 (Invoices) |
| Dec income / expenses / profit | 45,342.79 / 26,151.00 / 19,191.79 | same |
| 2027 result | -665.37 | same; corporate tax revenue 46,885.63, tax 0.00 (small business relief) |
| Bank 31 Dec; statement | 64,765.20; matched to 0.00 after charge 25.00 | same |
| Cash (tills + safe) 31 Dec | 2,350.00 | 500.00 + 1,850.00 |
| Card money on the way | 9,360.00 | same |
| Owed to suppliers 31 Dec | 3,780.00 | same |
| Cash flow Dec start / end | 40,490.00 / 67,115.20 | same |
| Trial balance 31 Dec | balances | 125,860.00 both sides |
| Export file Dec | balances | 162,430.00 both sides |

Changing December after closing:

| Try | Result |
| --- | --- |
| Manual entry 31 Dec | refused, "The books are closed for this date" |
| Expense dated 20 Dec | refused |
| Supplier payment dated 30 Dec | refused |
| Close up to 30 Nov | refused, "These days are already closed" |
| Supplier bill dated 30 Dec | taken, booked 1 Jan, listed under "Arrived after the books were closed", in the next VAT return |
| Reverse a December entry; cancel a December expense | booked today (8 Jan); December unchanged (see faults 2, 3) |
| Undo a December bank match | allowed, books unchanged; matched again |

#### Not played
- Arabic, phone width, a venue server.
- Refund of a December invoice after closing (the accountant's role has no refund right); a supplier credit note was opened, not saved.
- Payroll, stock and cost of goods, loans, cheques, equipment and depreciation, customer accounts, e-invoicing, budget.
- A VAT refund; re-filing; Excel files opened in Excel itself; a real printer (PDF from the browser only).

---

## The guest's path again, with the connection cut at each step

On `claude/ordering-faults` at 75d28457, production build, 2 January 2027. Each request was dropped, or delivered with its answer dropped.

| Step | Result |
| --- | --- |
| Scan, menu | says so, offers another try or shows the saved menu |
| Send: answer lost, then reload, add a dish, raise a quantity, delivery order | nothing ordered twice (faults 5 held) |
| Allergy after ordering: answer lost, offline, back online | reaches the order; the phone claims it only once answered (fault 1 held) |
| Call a waiter: answer lost, tapped again | one call on the floor |
| Pay: answer lost, tapped again; return with no connection | paid once, shown after reload |
| Receipt with no connection | no way to try again: **fixed** on `claude/audit`, with a test |

Still open: fault 11 (set meal shows no "Contains") is not on that branch. Going offline after an allergy was already told says "This has not reached the kitchen" (a false alarm, on the safe side). Not cut: rating, sign-in code, offer code, tablet kiosk.
