# Audit 4: what is still there, a restaurant's month with a week offline, and the month in Arabic

2 January 2027, on `claude/stage-5` as it moved (each part says which commit). The repository is public, so security matters are described without steps.

## In short

- **Earlier faults:** of 146 rows from audits 1, 2, 3 and the checklist's lists, 124 are fixed, 8 partly and 14 still there. Table below.
- **The month:** March 2027 played to closed books and a filed VAT return, one week on a venue server without internet. The money agreed to the fil except payroll tips (fault M1). After the sync all 306 tables compared were identical.
- **In Arabic only:** every March figure asked for matched and the Arabic reads well; the faults are in exports, paper and finding last month.

## Found in this round, worst first

| # | Fault | Module | State |
| --- | --- | --- | --- |
| M1 | A card tip given back to the guest is still paid to staff in payroll; the tips account goes negative | people | open |
| M2 | The VAT page ignores a monthly VAT period and files the last calendar quarter | tax | open |
| A1 | The journal's Excel export never finished | web | **fixed** (worker off; test; a real 80 KB export checked) |
| A3 | Printed VAT return, month report and stock and payroll sheets name no company or period | tax, ledger, web | open |
| A4 | The profit page cannot show last month | insights | open |
| A5 | "Sales" is a different number in reports, budget, income statement and e-invoicing | ledger, insights | open |
| A6 | The day report during an open shift looks 500.00 short | payments | open |
| A7 | English on Arabic screens though Arabic exists (menu sections, stored discount reasons, branch and company names) | catalog, ordering, tax | open |
| A8 | Invoice and credit note printed from an Arabic screen scramble English punctuation | tax | **fixed** (left-to-right sheet; e2e/tax.spec.ts). The Arabic-less "on" in the VAT line and the two date styles remain |
| A9 | A new dish cannot be saved with an Arabic name only | catalog | open |
| M3 | A cost paid today from the bank is recorded as a cheque cashed | ledger | open |
| A10 | Excel sheets open left to right; two exports write dates as text | web, insights, payments | open |
| A11-13 | Period resets when changing report; empty voids report says there were no sales; small wording | insights | open |

## Also done in this round

- Stage-5 was red three times while I worked (6 unit tests; then 2 browser tests); I fixed or saw them fixed each time and told the lead.
- Small fixes, each with a test that failed first: the Excel export; left-to-right invoices; four texts that promised or denied what is not so (campaign sending, alcohol report, an English example on an Arabic screen, a stale note on table codes).
- [CHECKLIST.md](../../CHECKLIST.md) re-graded against the code: its counts are at the top.

## Limits

- The checklist rows were graded by reading code, tests and screens, not by running each row's test.
- The fault table was checked on b52f16c2, then three rows again by reading 9757211a. Later joins may have fixed more.
- The month's bulk days repeat one mix of bills and went through the API. No real printer, terminal or Excel.

## Earlier faults, one table

"From" says which audit; audit 1 and 2 letters and numbers are those of their reports, G, X and P are the gaps, contradictions and promises at the end of the checklist.

### Still there or partly

| From | Fault | What | State | Proof | What is left |
| --- | --- | --- | --- | --- | --- |
| audit 1, 2, checklist | A6 | Max quantity of extra unusable | partly | guest/order/item-sheet.tsx:90 still sends qty 1 per option; staff side e2e/ordering.spec.ts (run, passed) | Guest phone cannot take an extra twice |
| audit 1, 2, checklist | O7 | Paid ready bill loses table | still there | own temp vitest: paid bill with ready ticket on board() as food_ready, tableIds []; ordering/application/orders.ts board() | Waiter cannot see where to take paid food |
| audit 1, 2, checklist | O8 | Kitchen refused on Receive delivery | still there | own temp vitest: kitchen role forbidden on purchasing orders, receipts, suppliers, ingredients | Page useless for cooks |
| audit 1, 2, checklist | O9 | Pay on phone offered with no internet | partly | ordering/application/guest/state.ts canPayOnline (about :169) ignores the line; payments/application/online.ts fails before recording (code read) | Button still offered with no line |
| audit 1, 2, checklist | O14 | Staff land on empty office page | partly | pages/public/login/page.tsx:27 navigate('/'); console/home shows only a greeting without insights.view (code read; unchanged) | Email sign-in of cashier, waiter, cook |
| audit 1, 2, checklist | O24 | First-time guest cannot declare allergy | still there | contracts/ordering/guest.ts has allergies only for a known guest (:314); item-sheet.tsx and checkout.tsx offer a note only | Allergy only as free text |
| audit 1, 2, checklist | G1 | Nothing to open on | partly | origin/main is dfe15128; HEAD b52f16c2 is not on it | Code not on main; hosting not verifiable here |
| audit 1, 2, checklist | G6 | Owner setting up alone | partly | nothing here can show an untrained person doing setup | Nobody untrained has tried setup |
| audit 1, 2, checklist | G9 | No delivery app connects | still there | channels/infrastructure/apps.ts header: none of the real connections works | Needs partner approval |
| audit 1, 2, checklist | X2 | Screens say Bill and Receipt | still there | locales ordering/en.json:208 "Bill"; payments/en.json:130 "Receipt {number}" | Glossary or screens to change |
| audit 1, 2, checklist | X3 | Screens say dish | still there | locales stock/en.json:155 and many others (catalog, library, insights) | Same |
| audit 1, 2, checklist | X4 | Booking, Chat in code and tables | still there | migrations/2200_inbox_core.sql:162 inbox.chat; inbox/domain/chat.ts; GLOSSARY.md unchanged | Glossary to allow or rename |
| audit 1, 2, checklist | X5 | Delivery app vs Aggregator | still there | locales channels/en.json "Delivery apps"; GLOSSARY.md:168 unchanged | Glossary note |
| audit 1, 2, checklist | X10 | Venue Wi-Fi page vs cloud cards | still there | docs/modules/ordering.md:60 unchanged; table cards use guestUrl, the cloud address (sync/index.ts:74); INSTALL.md:117 names venues but not this | Say how a phone reaches the venue |
| audit 1, 2, checklist | X13 | Legal numbers lack date and source | partly | uae-rules/src/fees.ts:100 VAT_RATE_BP bare; safety.ts:553 source, no start date | VAT rate, food limits, ages |
| audit 1, 2, checklist | P9 | Age checks and alcohol reports | partly | the promise of a report is gone (promises.test.ts:16, passed); no alcohol sales report found | No alcohol sales report |
| audit 3 | 9 | After midnight pages open on new date | partly | expenses fixed (features/ledger/expenses.tsx:162); console/money-shifts/page.tsx:32, money-payments/page.tsx:24, features/ledger/common.tsx:6, features/segments/common.tsx:10 use the calendar date | Payments, shifts, ledger, rooms and sunbeds open on the business day |
| audit 3 | 10 | Cash refund not rounded to the coin | still there | payments/application/refunds.ts:122 uses credit note total; no roundToCoin in the file | Round cash given back and book the difference |
| audit 3 | 11 | Z report misses safe drop and difference | still there | own temp vitest: closed with 150.00 to safe, shift report dropped 0, no movement; shift.ts:388 only emits; report-view.tsx has no difference or reason line | Record the drop; print difference and reason |
| audit 3 | 25 | "Opening float" English on Arabic Z | still there | shift.ts:203 stores English; features/payments/report-view.tsx:104 prints m.reason as is (also "Closing the shift", "Foreign notes to the safe" in events) | Translate for float movements |
| audit 3 | 26 | Pass sale recorded as gift card | still there | payments/application/value-sales.ts purposeOf books a pass as gift_card; ledger/domain/posting.ts:57 | Say pass in journal and Excel |
| audit 3 | 30 | Supplier price credit leaves stock cost high | still there | stock/application/sales.ts onSupplierCredit returns when nothing was sent back (code read) | Lower cost of goods and prices on a value credit |

### Fixed

| From | Fault | What | State | Proof | What is left |
| --- | --- | --- | --- | --- | --- |
| audit 1, 2, checklist | A1 | Pre-order vanishes | fixed | ordering/preorders.test.ts:37 | - |
| audit 1, 2, checklist | A2 | Move/merge drops allergies | fixed | ordering/allergies.test.ts:91-150; e2e/ordering.spec.ts:139 | - |
| audit 1, 2, checklist | A3 | Stale allergy window overwrites | fixed | allergies.test.ts:154,167; e2e/ordering.spec.ts:139 | - |
| audit 1, 2, checklist | A4 | Allergy ack skipped | fixed | allergies.test.ts:179 | - |
| audit 1, 2, checklist | A5 | Due time not shown | fixed | e2e/ordering.spec.ts:194 | - |
| audit 1, 2, checklist | A7 | Repeat round after bill not flagged | fixed | preorders.test.ts:98 | - |
| audit 1, 2, checklist | A8 | Sold out unreachable on devices | fixed | e2e/ordering.spec.ts:236 (paired kitchen screen) | - |
| audit 1, 2, checklist | A9 | Station printer unused | fixed | devices/devices.test.ts:209 | - |
| audit 1, 2, checklist | A10 | Devices not wired to till | fixed | e2e/devices.spec.ts:275; devices.test.ts:429 | - |
| audit 1, 2, checklist | B1 | Guest codes never sent | fixed | inbox/index.ts:48 registers sender; inbox.test.ts:215 | No production-mode test |
| audit 1, 2, checklist | B2 | Passes cannot be used | fixed | payments/passes.test.ts:75; e2e/payments.spec.ts:139 | - |
| audit 1, 2, checklist | B3 | Gift cards not in books | fixed | payments/gift-cards.test.ts:70,144 | - |
| audit 1, 2, checklist | B4 | Deposit nobody can pay | fixed | e2e/reservations.spec.ts:104; reservations/deposits.test.ts:77,137 | - |
| audit 1, 2, checklist | B5 | Blocked guest not flagged | fixed | reservations/blocked.test.ts:30,43; e2e/reservations.spec.ts:168 | - |
| audit 1, 2, checklist | B6 | Driver link uses staff address | fixed | channels/application/drivers.ts:166 uses guestUrl; no location.origin in drivers page (code) | No test of the host name |
| audit 1, 2, checklist | B7 | Driver cash in no shift | fixed | channels/drivers.test.ts:53-115 | - |
| audit 1, 2, checklist | C1 | Short delivery blocks reorder | fixed | purchasing/purchasing.test.ts:205 | - |
| audit 1, 2, checklist | C2 | Waste photo write-only | fixed | e2e/stock.spec.ts:214 | - |
| audit 1, 2, checklist | C3 | Delivery photo write-only | fixed | e2e/purchasing.spec.ts:178 | - |
| audit 1, 2, checklist | C4 | Suggests latest, not cheapest | fixed | purchasing.test.ts:265 | - |
| audit 1, 2, checklist | C5 | Expired goods taken silently | fixed | purchasing.test.ts:259 | - |
| audit 1, 2, checklist | C6 | English on Arabic screen | fixed | shared/i18n/promises.test.ts:21 (passed) | - |
| audit 1, 2, checklist | C7 | No ID prompt for staff | fixed | ordering/id-check.test.ts:41; e2e/ordering.spec.ts:290 | - |
| audit 1, 2, checklist | C8 | Guest pages show first brand | fixed | ordering/guest.test.ts:374,384 | - |
| audit 1, 2, checklist | D1 | "VAT is added" on inclusive prices | fixed | pages/guest/order/charges.test.ts (D1) | - |
| audit 1, 2, checklist | D2 | Till company form lacks address | fixed | e2e/ordering.spec.ts:463-470; payments/company-bill.test.ts | - |
| audit 1, 2, checklist | D3 | Modifiers English only on invoice | fixed | own temp vitest: Arabic option name on invoice (passed); devices/domain/documents.ts:95 | - |
| audit 1, 2, checklist | D4 | RAK minimum age 18 | fixed | id-check.test.ts:76 | - |
| audit 1, 2, checklist | D5 | No minAge prompt at till | fixed | id-check.test.ts:41; e2e/ordering.spec.ts:290 | - |
| audit 1, 2, checklist | D6 | Send button omits charges | fixed | pages/guest/order/charges.test.ts (D6) | - |
| audit 1, 2, checklist | E1 | Order added twice | fixed | preorders.test.ts:61; e2e/ordering.spec.ts:194 | - |
| audit 1, 2, checklist | E2 | Offline install fails | fixed | deploy/test.sh:112-119 asserts it (read, not run here) | - |
| audit 1, 2, checklist | E3 | Update without way back | fixed | deploy/test.sh:125-133 (read, not run here); update.sh | - |
| audit 1, 2, checklist | E4 | Paused does nothing | fixed | ordering/paused.test.ts:37-110 | - |
| audit 1, 2, checklist | E5 | Table cards no logo | fixed | own temp browser test: logo loads on /print/table-cards | - |
| audit 1, 2, checklist | E6 | No password reset | fixed | identity/recovery.test.ts:57,136,194 | - |
| audit 1, 2, checklist | U1 | Move drops allergy | fixed | allergies.test.ts:105,126 | - |
| audit 1, 2, checklist | U2 | Second screen erases allergy | fixed | allergies.test.ts:154 | - |
| audit 1, 2, checklist | U3 | Ticket ready by tapping | fixed | allergies.test.ts:179 | - |
| audit 1, 2, checklist | U4 | Booking allergy not on order | fixed | api/test/booking-to-kitchen.test.ts:70-130 | - |
| audit 1, 2, checklist | U5 | Minimum top-up overbills | fixed | nightlife/nightlife.test.ts:405,420 | - |
| audit 1, 2, checklist | U6 | Catering client pays twice | fixed | segments/catering.test.ts:130 | - |
| audit 1, 2, checklist | U7 | Back-office refund gives no money | fixed | payments/owed-refunds.test.ts:75 and :164 (passed); e2e/payments.spec.ts:235 en and ar (passed) | - |
| audit 1, 2, checklist | U8 | Company card money on no bill | fixed | payments/company-bill.test.ts:133; e2e/ordering.spec.ts:463 | - |
| audit 1, 2, checklist | U9 | Gift card and pass sales | fixed | gift-cards.test.ts:70; passes.test.ts:66,75 | - |
| audit 1, 2, checklist | U10 | Package refund credits room | fixed | segments/hotel.test.ts:155 | - |
| audit 1, 2, checklist | U11 | Comp burns entry credit | fixed | nightlife.test.ts:897 | - |
| audit 1, 2, checklist | U12 | No age prompt | fixed | id-check.test.ts:41; e2e/ordering.spec.ts:290 | - |
| audit 1, 2, checklist | U13 | Import reads 1,5 as 15 | fixed | setup/setup.test.ts:336 | - |
| audit 1, 2, checklist | U14 | Pre-order never on kitchen | fixed | preorders.test.ts:37 | - |
| audit 1, 2, checklist | O1 | No way back from forgotten password | fixed | recovery.test.ts:57 | - |
| audit 1, 2, checklist | O2 | Print receipt Close stuck | fixed | own temp browser test: Close leaves the sheet; features/tax/receipt.tsx:69 | - |
| audit 1, 2, checklist | O3 | Free or zero bill has no button | fixed | e2e/ordering.spec.ts:413 | - |
| audit 1, 2, checklist | O4 | Refunded sunbed stays booked | fixed | segments/hotel.test.ts:302 | - |
| audit 1, 2, checklist | O5 | Catering Invoice link dead | fixed | e2e/segments.spec.ts:151 | - |
| audit 1, 2, checklist | O6 | Catering invoice lacks emirate | fixed | segments/catering.test.ts:158 | - |
| audit 1, 2, checklist | O10 | Counter basket hides size and milk | fixed | own temp browser test: basket shows Full fat | - |
| audit 1, 2, checklist | O11 | Swapped milk not scaled | fixed | stock/stock.test.ts:148 | - |
| audit 1, 2, checklist | O12 | Refund takes stamps below zero | fixed | guests/flows.test.ts:235 (passed) | - |
| audit 1, 2, checklist | O13 | Cannot import into live menu | fixed | own temp vitest with allergensConfirmed (no problems); setup-imports/page.tsx:99,210 | - |
| audit 1, 2, checklist | O15 | Discounts report names waiter | fixed | api/test/till-to-reports.test.ts:261 | - |
| audit 1, 2, checklist | O16 | Invoice prints DXB | fixed | e2e/tax.spec.ts:42 | - |
| audit 1, 2, checklist | O17 | Modifiers English on Arabic invoice | fixed | own temp vitest (see D3) | - |
| audit 1, 2, checklist | O18 | Run out does not say which | fixed | features/ordering/refusal.ts:18 names dish and count (code) | No test of the sentence |
| audit 1, 2, checklist | O19 | Practice order stays on kitchen | fixed | ordering/practice.test.ts:233 | - |
| audit 1, 2, checklist | O20 | Guest menu lists Entry, top-up | fixed | ordering/guest.test.ts:128 | - |
| audit 1, 2, checklist | O21 | Room Excel and resend after refund | fixed | segments/hotel.test.ts:278; console/hotel/page.tsx:127 says package | Excel column is code-read only |
| audit 1, 2, checklist | O22 | 100 catering guests counted 300 | fixed | segments/catering.test.ts:158 | - |
| audit 1, 2, checklist | O23 | Same PIN and name; To do unexplained | fixed | setup/setup.test.ts:357; features/setup/business-step.tsx:71,95 (code) | - |
| audit 1, 2, checklist | O25 | Receipt link gone after reload | fixed | own temp browser test: Your table shows Receipt B1-000001 | - |
| audit 1, 2, checklist | G2 | No print, drawer, terminal | fixed | e2e/devices.spec.ts:275; devices.test.ts:429 | Never tried on real hardware |
| audit 1, 2, checklist | G3 | Allergy warnings lost | fixed | allergies.test.ts:91-340 | - |
| audit 1, 2, checklist | G4 | Pre-orders disappear | fixed | preorders.test.ts:37; e2e/ordering.spec.ts:194 | - |
| audit 1, 2, checklist | G5 | Money and legal figures wrong | fixed | gift-cards.test.ts:70; passes.test.ts:75; company-bill.test.ts; charges.test.ts | See U7 for a newer money fault |
| audit 1, 2, checklist | G7 | Owner sees nothing | fixed | e2e/insights.spec.ts:49 (passed) | - |
| audit 1, 2, checklist | G8 | No ID prompt | fixed | id-check.test.ts:41 | - |
| audit 1, 2, checklist | G10 | Bars and clubs get nothing | fixed | nightlife/nightlife.test.ts; e2e/nightlife.spec.ts:11 | - |
| audit 1, 2, checklist | X1 | Venue type switches nothing | fixed | e2e/segments.spec.ts:111; shared/lib/route.ts:64 | - |
| audit 1, 2, checklist | X6 | Tab and Minimum Spend missing | fixed | nightlife.test.ts:321,554 | - |
| audit 1, 2, checklist | X7 | Settings: money not taken yet | fixed | text gone from locales; e2e/reservations.spec.ts:104 | - |
| audit 1, 2, checklist | X8 | Cheapest supplier | fixed | purchasing.test.ts:265 | - |
| audit 1, 2, checklist | X9 | INSTALL vs update.sh | fixed | deploy/update.sh; deploy/test.sh:125-133 (not run here) | - |
| audit 1, 2, checklist | X11 | reservations.md says table code not built | fixed | own search: the sentence is gone from docs/modules/reservations.md | - |
| audit 1, 2, checklist | X12 | Campaigns: sending comes later | fixed | shared/i18n/promises.test.ts:11 (passed) | - |
| audit 1, 2, checklist | X14 | RAK age 18 | fixed | id-check.test.ts:76 | - |
| audit 1, 2, checklist | P1 | Dish library coming soon | fixed | e2e/library.spec.ts:90 | - |
| audit 1, 2, checklist | P2 | Card terminal Connected | fixed | devices.test.ts:429; apps/bridge/src/terminal.ts | Real terminal never tried |
| audit 1, 2, checklist | P3 | Station printer address | fixed | devices.test.ts:209 | - |
| audit 1, 2, checklist | P4 | Passes cannot be used | fixed | passes.test.ts:75; e2e/payments.spec.ts:139 | - |
| audit 1, 2, checklist | P5 | Campaign channel Email | fixed | guests/email-campaign.test.ts:15 (passed) | - |
| audit 1, 2, checklist | P6 | Supplier e-invoices arrive and stop | fixed | purchasing/einvoice-bill.test.ts:15 | - |
| audit 1, 2, checklist | P7 | Paused branch keeps selling | fixed | ordering/paused.test.ts:37 | - |
| audit 1, 2, checklist | P8 | Door device, no door screen | fixed | pages/pos/door; e2e/nightlife.spec.ts:11 | - |
| audit 1, 2, checklist | P10 | Deposit requested, no way to pay | fixed | e2e/reservations.spec.ts:104; deposits.test.ts:137 | - |
| audit 1, 2, checklist | P11 | "5% VAT is added" | fixed | charges.test.ts (D1) | - |
| audit 3 | 1 | Package pays with no manager approval | fixed | segments/hotel.test.ts:341 (passed) | - |
| audit 3 | 2 | Drink token frees a whole bottle | fixed | nightlife/nightlife.test.ts:970 and :1000 (passed) | - |
| audit 3 | 3 | Drink credit lost without wristband | fixed | nightlife/nightlife.test.ts:1029 (passed) | - |
| audit 3 | 4 | Online beach price without charges | fixed | segments/beach-online-charges.test.ts:46 (passed) | - |
| audit 3 | 5 | Sunbed ordered by table code, not booked | fixed | ordering/guest.test.ts:140 (passed); pass items included in segments/application/beach.ts:225 | - |
| audit 3 | 6 | Table order silent at counter and tables | fixed | ordering/guest-news.test.ts:36; e2e/ordering.spec.ts:733 (both passed) | - |
| audit 3 | 7 | allergen.eggs and allergen.peanuts raw | fixed | shared/i18n/allergens.test.ts:29 (passed) | - |
| audit 3 | 8 | Hotel has no account | fixed | api/segments/hotel-account.test.ts:34 and :65 (passed); picker in console/hotel page; statement and payment in features/ledger/house-accounts.tsx | Owner must pick the account; none by default |
| audit 3 | 12 | A4 unit price leaves out options | fixed | packages/core/test/line-price.test.ts:5 (passed); features/tax/receipt.tsx:220 uses unitPriceSold | - |
| audit 3 | 13 | Guest bill does not add; till shows no charges | fixed | e2e/guest-ordering.spec.ts:264 en and ar; core/test/bill-rows.test.ts:19 (passed). But payments.spec.ts:871 is red, see below | (new: print bill markup) |
| audit 3 | 14 | Money columns do not add | fixed | apps/api/test/till-to-reports.test.ts:253 (passed); console/invoices/page.tsx now exports service, fee, rounding | - |
| audit 3 | 15 | Package covers everything | fixed | segments/package-limits.test.ts:39, :50, :61 (passed) | - |
| audit 3 | 16 | Child pass looks like adult pass | fixed | segments/package-limits.test.ts:73 (passed); console/beach/page.tsx:154 and guest/beach-book/page.tsx:38 show the pass name | - |
| audit 3 | 17 | Gift card code shown once | fixed | e2e/payments.spec.ts:124 (passed); payments/code-again.test.ts (passed); features/payments/code.tsx copy, print, share | - |
| audit 3 | 18 | No new guest from counter; cup name lost | fixed | e2e/segments.spec.ts:513 en and ar (passed) | - |
| audit 3 | 19 | Free coffee easy to miss | fixed | e2e/payments.spec.ts:949 en and ar (passed) | - |
| audit 3 | 20 | Change gone after receipt | fixed | e2e/payments.spec.ts:523 block, asserts change after closing the receipt (passed) | - |
| audit 3 | 21 | Call card covers, returns, no allergy | fixed | e2e/inbox.spec.ts:123 (passed) | - |
| audit 3 | 22 | Raw help keys on nested pages | fixed | features/help/texts.test.ts:18; e2e/every-page.spec.ts:34 en and ar (passed) | - |
| audit 3 | 23 | Night Excel misses promoters, given away, walk-outs | fixed | features/nightlife/report-rows.test.ts:19 (passed) | - |
| audit 3 | 24 | Emirate printed as DXB | fixed | e2e/tax.spec.ts:43 asserts "Dubai / دبي" (not run); features/tax/receipt.tsx:88-89 | - |
| audit 3 | 28 | Drawer open past closing: day reports do not add | fixed | payments/drawer-over-days.test.ts:18 (passed); e2e/payments.spec.ts:266 (passed) | - |
| audit 3 | 31 | VAT note says boxes 3,6,7,10 not recorded | fixed | own read: locales/tax/en.json:119 no longer says it | - |
| audit 3 | 32 | No way to record VAT paid or refunded | fixed | apps/api/test/vat-payment-to-books.test.ts:20 (passed); e2e/tax.spec.ts (passed) | - |
| audit 3 | 33 | Late bill books goods today | fixed | apps/api/test/late-bill-month-end.test.ts:14 (passed); bills.ts passes came: input.date | - |
| audit 3 | 35 | Open shift prefills a drawer in use | fixed | features/payments/free-drawer.test.ts:12; e2e/payments.spec.ts:266 (passed) | - |
| audit 3 | 27 | Refund of old package meal raises today's allowance | fixed | segments hotel.ts: postings carry allowanceDay; a refund returns to its meal’s day (code read on 9757211a) | - |
| audit 3 | 29 | Room charges: returns as plus, no date | fixed | console/hotel/page.tsx: signed amounts, day and invoice columns (code read on 9757211a) | - |
| audit 3 | 34 | Last night's bill uses today's package | fixed | segments hotel.ts chargePackage counts the meal’s day (code read on 9757211a) | - |

---

## Audit 4: March 2027 at one restaurant, to closed books and a filed VAT return

### The month

Saffron Table, one branch in Karama (Dubai), TRN registered, trading 1 to 31 March 2027 on shifted server and browser clocks. Menu prices are final prices: 7% municipality fee with VAT on it, 10% service charge on waiter bills, cash rounded to 25 fils, US dollars taken. From 8 to 14 March the branch ran on its own venue server with the link to the cloud cut by a proxy; it was then synced, compared and moved back to the cloud. The books were closed to 31 March on 1 April and the VAT return marked as filed.

The money agrees to the fil everywhere except payroll tips (fault 1). No product code was changed, nothing was written to git.

#### What was played

| Step | How |
|---|---|
| Sign up, company TRN, users, fees, till, tables, suppliers, ingredients, menu, recipes, staff and pay | API |
| Supplier bills (with and without VAT, goods into stock), a supplier credit with goods returned, expenses from bank, petty cash and till, card payout, house account, no-show fee | screen |
| Counter and table sales; cash, card with tip, US dollars, gift card, house account, deposit, part payments; discount and comp with manager PIN | screen (1, 2, 8, 15, 31 March) |
| Gift card sold and used; deposit taken, used, given back; booking deposit forfeited on a no-show | screen (booking and its deposit by API) |
| Refunds: full cash, part card, house account, to the gift card, card with the tip given back | screen (one part refund of a venue bill by API) |
| Bill opened again and settled again (cloud and venue); walk-out on a tab, one paid later, one written off | screen |
| Drawer opened, counted blind (with dollars) and closed, pay out | screen on representative days, API on bulk days |
| Bulk trade: 8 bills a day from one fixed mix, cash and card (25 to 28 March twice) | API |
| Venue week: the screen cases above plus goods receipt, bill, expense, waste and staff meals, all offline | screen and API on the venue server |
| Meanwhile in the cloud: a supplier payment and a company expense | API |
| Supplier payments (transfer and cheque), customer receipt, cash banked, fridge bought, insurance paid ahead, advance, bank statement matched | API |
| Month-end stock count, late supplier bill | API, screen |
| Payroll prepared, approved, marked paid; month closed; VAT marked as filed | screen |
| After closing: an April refund of a March sale, a March expense (refused), April VAT | API |

Till: it takes foreign cash. Refunds go back only the way the money came, so "refund to another method" does not exist (a reopened bill gives back the same way too).

#### Numbers

My figures come from my own list of what was done and my own arithmetic.

| Figure (AED, March) | Mine | System | Agrees |
|---|---|---|---|
| Net sales (incl. kept no-show fee 190.48) | 28,628.17 | 28,628.17 | yes |
| Service charge | 1,712.76 | 1,712.76 | yes |
| Municipality fee | 1,990.18 | 1,990.18 | yes |
| Output VAT | 1,616.89 | 1,616.89 | yes |
| Total charged (cash rounding -0.10) | 33,947.90 | 33,947.90 (days, staff, channels, methods reports) | yes |
| Refunds / discounts | 473.00 / 61.00 | 473.00 / 61.00 | yes |
| Card and cash tips, net of the refunded one | 180.00 | 180.00 (methods report, account 2400 before payroll) | yes |
| VAT return: box 1b | 32,331.11 / 1,616.89 | same | yes |
| VAT return: box 9 | 67,119.05 / 3,355.95 | same | yes |
| VAT return: box 14 | -1,739.06 | -1,739.06 | yes |
| Every drawer counted (incl. USD 25 and USD 20) | exact | "Exactly right" | yes |
| Cash in tills and safe | 7,865.50 | 7,865.50 | yes |
| Petty cash | 685.00 | 685.00 | yes |
| Card money not yet paid out | 9,954.00 | 9,954.00 | yes |
| Bank 31 March / after wages on 1 April | 45,576.40 / 23,685.02 | same; statement fully matched | yes |
| Stock quantities, 7 ingredients (some negative until the late bill) | same | same | yes |
| Count differences: lamb 30.00, water 5.00 | 35.00 | 35.00 | yes |
| Stock value | 1,483.80 | 1,483.80 (account 1400) | yes |
| Cost of goods, waste, staff meals, count | 5,156.32 | 5,156.32 | yes |
| Receivable (Gulf Traders) | 92.00 | 92.00 | yes |
| Gift cards not used / deposits held | 152.00 / 0.00 | 152.00 / 0.00 | yes |
| Suppliers owed | 1,554.00 | 1,554.00 | yes |
| Loss for March | 35,867.89 | 35,867.89 | yes |
| Trial balance | balanced | balanced | yes |
| Balance sheet: assets = liabilities + equity - loss | 92,312.65 | 92,312.65 = 28,180.54 + 100,000.00 - 35,867.89 | yes |
| Cash flow closing | 54,126.90 | 54,126.90 | yes |
| Service charge shared (50%) | 856.38 | 856.38 | yes |
| Payroll earnings / to pay | 22,436.38 / 21,886.38 | 22,441.38 / 21,891.38 | **no (fault 1)** |
| Tips account after payroll | 0.00 | 5.00 the wrong way | **no (fault 1)** |
| Closed month: March expense afterwards | refused | refused | yes |
| April refund of a March sale | April VAT, March unchanged | -48 fils in April; March loss unchanged | yes |

Venue week: all 306 synced tables were the same on both servers after reconnecting (rows that never go to a venue left out), nothing waiting, no clashes, no failed events or jobs. The day reports for 8 to 14 March were byte-for-byte the same, and stock matched. Invoice numbers B1-000001 to B1-000291 have no gaps or repeats.

#### Faults, worst first

**1. A card tip given back to the guest is still paid to the staff in payroll.**
- Harm: the business pays the tip twice (guest and staff); "Tips belonging to staff" goes negative; wage cost is understated by the same amount. It grows with every such refund.
- Steps: sell by card with a 5.00 tip; Till > Paid bills > Refund > Everything, tick "Give the tip back too", give back; Team > Payroll, prepare the month (tips through payroll on, staff with hours).
- Happened: the tip pool was 185.00 (46.25 each for four). After approval account 2400 stood at 5.00 debit. Expected: 180.00 and 0.00. Seen with B1-000290 (174.00 given back, tip included).
- Files: `apps/api/src/modules/people/application/reminders.ts` (`noteCreditNote` writes `tipFils: 0`; the returned tip arrives with `payments.refunded`, which people does not listen to; see `people/index.ts`).
- Module: people.

**2. The VAT page ignores the VAT period the company set, and files the last calendar quarter.**
- Harm: a monthly filer is shown, and can mark as filed, three months in place of one. The return on screen is then not the one to type into the portal. After it, choosing 1 to 31 March shows zeros, because those documents now sit in the Jan to Mar filing.
- Steps: Money > Cash flow > "Warning and VAT period", set VAT filed every month (done here by API, `vatPeriodMonths: 1`); on 1 April open Money > VAT return.
- Happened: From 2027-01-01 To 2027-03-31; "Mark as filed" recorded that quarter. Expected: 1 to 31 March. The figures were the same here only because nothing was sold before March.
- Files: `apps/web/src/pages/console/vat/page.tsx` (`lastQuarter`).
- Module: tax (web).

**3. A cost paid "in full today, from the bank" is recorded as a cheque cashed.**
- Harm: the cheque list and the journal show a cheque that was never written ("Cheque of Insurance 2027 cashed", no number). An accountant will look for it. Money and VAT are right.
- Steps: Money > Expenses, add a repeating cost, choose "Paid in full today, from the bank" (done here by API, `paidNow: true`); open the cheques list or the journal.
- Happened: a cleared cheque row, number empty, 12,600.00. Expected: a plain bank payment.
- Files: `apps/api/src/modules/ledger/application/recurring.ts` (`addRecurring`).
- Module: ledger.

Seen again from audit 3, not re-reported: 11 (the day report says 0.00 moved to the safe) and 31 (the VAT page note about boxes 3, 6, 7, 10).

#### Not played

- Guest QR and online ordering, delivery apps and drivers, online payment, chargebacks, prepaid pass, guest credit, loyalty, staff-meal payment, canteen, hotel and beach, catering, night door and VIP.
- Loans, cheques received, corporate tax, budget, audit file, e-invoicing, wage file (no bank details entered), printing.
- Recording the VAT refund itself (audit 3 fault 32: there is no screen).
- Stock transfers, prep items, a second branch.
- Arabic: left to the next reader.
- The one open month-end item (0.12 of goods without a bill) is my own test delivery, not a fault.
- Bulk days repeat one mix of eight bills, so the trade is not realistic and the month makes a loss.


---

### The owner who reads Arabic only

Played on a copy of the month database (`mubinflow_w2_arabic`), clock at 1 April 2027, everything in Arabic, desktop (1366) and phone (390). No product code changed, nothing written to git.

Overall: the Arabic is natural business Arabic, the layout mirrors correctly, on-screen dates (dd/mm/yyyy) and dirham amounts are consistent, and no page overflowed sideways on the phone. Every March figure asked for matched. The faults are in exports, paper, a few untranslated spots and finding last month.

#### Questions asked

| Question | Where answered | Answer (March) | Matches? |
|---|---|---|---|
| Net sales | Reports > by day, other dates 1-31/3 | 28,628.17; charged 33,947.90 | yes |
| Did we make money | Accounts > income statement (the "am I profitable" page cannot show March) | loss 35,867.89 | yes |
| VAT to pay or get back, why | VAT return | get back 1,739.06; output 1,616.89, input 3,355.95 | yes |
| Cash and bank | Accounts > balance sheet to 31/3; cash flow for "now" | tills+safe 7,865.50, petty 685.00, bank 45,576.40 | yes |
| Who owes us | Customer accounts, statement | 92.00 (Gulf Traders) | yes |
| Whom we owe | Pay suppliers | 1,554.00 | yes |
| Stock left | Stock, usage | value 1,483.80; count loss 35.00, waste 20.00 | yes |
| Staff cost | Payroll; income statement | net 21,891.38; earnings 22,441.38; salaries 22,206.38 + end of service 980.97 | yes (with the month's known tip fault) |
| Given away | Discounts report; income statement | discounts 61.00, staff meals 13.00, waste 20.00 | yes |
| Refunds | Refunds report | 473.00 | yes |
| Walk-outs | Only "unpaid bills (bad debts)" in the income statement; I saw no walk-out list | 36.00 written off | yes |
| Gift cards, deposits open | Balance sheet; gift cards and deposits screens (no total on the gift card screen) | 152.00 / 0.00 | yes |
| Is the month closed | Month end, Accounts > close books, VAT status | closed to 31/3, return filed | yes; no reopen action seen |
| Invoice, statement | Invoices; customer account | Arabic statement good; invoice bilingual (fault 8) | yes |
| Everyday actions | counter sale, refund, booking, new dish, new ingredient, expense | all completed (dish only after typing an English name, fault 9) | - |

#### Faults, worst first

1. **Large Excel exports never finish.** Harm: the journal cannot be taken to the accountant; the button spins with no message. See: Accounts > Journal > Excel (still busy after 60 s; all 5 journal pages were fetched, no file). Console: creating a worker from `blob:` violates `script-src 'self'`. Not Arabic-specific; other long lists are likely to hit it (invoices, 292 rows, still worked). File: `apps/web/src/shared/lib/spreadsheet.ts` (the `write-excel-file` browser build starts a worker; the library also ships a single-thread build). Module: web shared.
2. **The ingredient form shows raw keys `allergen.eggs` and `allergen.peanuts`.** Harm: the person cannot tell which allergen they are ticking. See: Stock > add ingredient, allergens. Both languages. Files: `shared/i18n/locales/stock/{en,ar}.json` have `allergen.egg` / `allergen.peanut`, the contract sends `eggs` / `peanuts` (also used by `features/stock/recipe-editor.tsx`). Module: stock.
3. **Printed papers do not say whose they are or for which period.** Harm: the VAT return on paper/PDF has no company, TRN or period (the from/to boxes are left out of print); the accountant's month report has no company or TRN; the stock and payroll sheets carry no company. Only "MubinFlow" heads the page. See: VAT return > print; Month end > accountant report > print. Files: `pages/console/vat/page.tsx`, `pages/print/month-report`, shared print header. Module: tax, ledger, web shared.
4. **"Am I making money?" cannot show last month.** Harm: on 1 April the owner sees only April (today / week / month) and no March result; it is on the accountant's Accounts page, which opens on year-to-date. See: Money > هل أحقق ربحاً؟. File: `pages/console/profit/page.tsx`. Module: insights.
5. **"Sales" is three different numbers.** Reports "الصافي" 28,628.17; Budget "المبيعات" and the income statement revenue 30,340.93 (service charge inside, the budget row does not say so); E-invoicing "مبيعاتك خلال آخر 12 شهراً" 28,602.22 when all-time net in reports was 28,619.27 (cause not traced). Module: ledger, insights.
6. **The day report during an open shift looks like a 500.00 shortage.** Expected in drawer 990.00 beside counted 490.00: expected includes the open drawer, counted does not, and nothing says so. See: open a shift, then Money > Shifts > تقرير اليوم. Module: payments.
7. **English on Arabic screens although Arabic exists.**
   - Dishes list, column "shows in": "All day", "Door and table charges" (the till shows طوال اليوم). `pages/console/menu-items/page.tsx` (`sectionNames`). Catalog.
   - Discounts report: "Manager's gift, Regular guest": preset reasons have Arabic names but the words of the cashier's screen language are stored. `features/ordering/reason-field.tsx`. Ordering.
   - Home subtitle "Saffron Table Restaurant LLC" (the Arabic company name is on invoices); fee statement heading "Karama, دبي, 2027-03" (English branch, raw month). Identity, tax.
   - Customer accounts Excel says "Gulf Traders LLC" where the screen says تجار الخليج. Ledger.
8. **Tax invoice and credit note printed from an Arabic screen scramble English punctuation.** ".All amounts are in UAE dirhams (AED)" with the stop in front, ".No", and the VAT line mixes "(on 179.05) 5%" out of order, with "on" having no Arabic. Credit note "date of supply" is 2027-03-01 beside "8 Mar 2027". See: Invoices > open > A4. Files: `pages/print/tax-invoice`, `pages/print/credit-note` (English lines need `dir="ltr"`). Module: tax.
9. **A new dish cannot be saved with an Arabic name only.** "الاسم (بالإنجليزية)" is required. See: Dishes > صنف جديد. Module: catalog.
10. **Excel sheets open left to right**, and the sales and payments exports write dates as text with hidden direction marks, so Excel cannot sort or filter them as dates (other exports use real dates). Seen in the files' XML, not in Excel itself. `shared/lib/spreadsheet.ts` (`rightToLeft`), reports/payments export columns. Module: web shared, insights, payments.
11. **Choosing another report throws the period back to "last 7 days"**, so each March question needs the dates typed again. Module: insights.
12. **Empty voids report says "no sales in this period" and offers to open the till**, after a month of sales. Module: insights.
13. Small: the kept no-show fee is counted under order type "الهاتف" (phone orders) in sales by order type; journal and notifications write the month as "2027-03"; an Arabic booking defaults the guest's message language to English; the screen-reader label of toasts is "Notification" (`shared/ui/feedback.tsx`).

Already in day-month.md and seen again, not re-counted: VAT page opens on the calendar quarter; tips account 5.00 the wrong way.

#### Not looked at

- Bill reopen and settle again, drawer count and close, walk-out, gift card sale, deposit use (only their screens or results).
- Kitchen, waiter, table and guest-facing screens; QR; most settings pages.
- Opening the Excel files in Excel; a real printer or thermal receipt.
- Native date and month boxes showed English (mm/dd/yyyy, "March 2027") and some downloads were named "download": both are most likely this headless browser (English UI, POSIX locale), so not counted. Worth one check on a real Arabic phone.

Screenshots: `a5/arabic/shots/`, exported files: `a5/arabic/dl/`.
