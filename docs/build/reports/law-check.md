# Law check: every UAE rule and where the system keeps it

Checked 2 January 2027 against the code at HEAD (`b6e45871`). The rules come from `docs/research/01` and `02`, plus the legal rules that only the code or research 03 states.

**How it was checked.** By reading code and test files. No test, build or server was run, so a named test means it exists, not that it passes. "By absence" means the law forbids something and no feature that does it was found. Nothing here is legal advice.

**Status words**

| Status | Meaning |
| --- | --- |
| Kept | The software does what the rule asks. Limits are named in the row |
| Partly | Some of it is done. The row says what is not |
| Missing | Nothing in the software does it |
| Not software | A paper, a person or an authority has to do it. The row says what the software shows |

**Paths.** `A/` = `apps/api/src/modules/`. `AT/` = `apps/api/test/`. `W/` = `apps/web/src/`. `U/` = `packages/uae-rules/src/`. `T/` = `packages/uae-rules/test/`. "No link" means the research gives none.

## VAT and invoices

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| FTA, all | Standard rate 5%, from a dated rule | 2018 | [law][LAW] | `U/fees.ts` `VAT_RATES`, a table over time; `vatRateOn(day)` is used for bills, credits, fees, transfers, delivery app commission and free goods; `T/vat-rate.test.ts`, `T/dated.test.ts`. `packages/core/src/tax.ts` keeps 500 only in its example profile | Done |
| FTA, all | No VAT and no "Tax Invoice" unless registered | 2018 | [FTA][FTAREG] | `A/tax/application/issue-invoice.ts`; `A/tax/invoice.test.ts` | Kept |
| FTA, all | Register above AED 375,000 in 12 months, may above 187,500, within 30 days | 2018 | [FTA][FTAREG] | Daily alert `A/tax/application/reminders.ts`; `A/tax/deadlines.test.ts`. Sales expected in the next 30 days are not forecast | Kept |
| FTA, all | Menu prices include VAT | in force | [VATP020][VATP020] | `W/pages/console/charges`, printed menu text; `packages/core/test/tax.test.ts` | Kept |
| FTA, all | Tax invoice within 14 days of supply | in force | [law][LAW] | Issued at close. Warning on a late company invoice (`A/tax/application/documents.ts`). No countdown; no test of the warning | Kept |
| FTA, all | Round to the fil, half up, per line then summed | in force | [law][LAW] | `packages/core/src/money.ts`; `packages/core/test/tax.test.ts`. VAT is worked out per group and shared over lines, not per line and summed | Partly |
| FTA, all | Excess input VAT lapses after 5 years | 2026-01-01 | [PwC][PWC26] | VAT credit is not carried forward or aged | Missing |
| FTA, all | No self-invoice for reverse charge | 2026-01-01 | [PwC][PWC26] | `A/tax/domain/vat-return.ts`; `A/tax/reverse-charge.test.ts` | Kept |
| FTA, all | Credit note says "Tax Credit Note" | 2026-10-01 | [EY][CD149] | `W/features/tax/receipt.tsx`, `A/devices/domain/documents.ts`; `A/tax/credit-note.test.ts` | Kept |
| FTA, all | Inseparable composite supplies taxed as one | 2026-10-01 | [EY][CD149] | Asked on Charges ("A set holding things taxed differently"): as the set is marked, or as its main part by value (`packages/core` `mainSupplyCategory`; `AT/composite-supply.test.ts`). How the rule reads for a set menu is not settled; until answered, as marked | Done |
| FTA, all | No input VAT on cash over AED 100,000 a supply or 1,000,000 in 12 months | 2027-01-01 | [MD 256][MD256] | `A/tax/domain/vat-return.ts`, per legal entity; warned on expense, asset and bill payment (`W/entities/cash-limit`); `A/tax/cash-limit.test.ts`, `e2e/tax-law.spec.ts`. Till paid-outs and "intended to be paid in cash" are not counted. The whole VAT is left out, with no review or override | Partly |
| FTA, all | Simplified invoice only if the buyer is unregistered or up to AED 10,000 | 2018 | [Exec. Reg.][ER] | `U/tax.ts` `needsBuyerAddress`; any buyer gets a full invoice; `A/tax/tax.test.ts` | Kept |
| FTA, all | No simplified form where an e-invoice is due | 2025 | [Exec. Reg.][ER] | A named buyer makes a full invoice (`A/tax/application/einvoicing.ts`) | Kept |
| FTA, all | Simplified invoice fields | 2018 | [Exec. Reg.][ER] | `issue-invoice.ts`, `receipt.tsx`; `AT/bilingual-papers.test.ts`, `e2e/tax.spec.ts` | Kept |
| FTA, all | Full invoice: buyer, number, supply date, unit price, rate, line amount, discount | 2018 | [Exec. Reg.][ER] | A4, thermal and browser 80 mm are complete (`e2e/tax.spec.ts` checks the 80 mm lines). The online receipt (`W/pages/guest/order/receipt.tsx`) has no unit price or VAT per line. Invoices are AED only | Partly |
| FTA, all | Tax credit note fields | 2018 | [Exec. Reg.][ER] | `A/devices/domain/documents.ts`; `A/tax/credit-note.test.ts` | Kept |
| FTA, all | Never edit or delete; linked credit note; no gaps in numbers | 2018 | [Exec. Reg.][ER] | `credit-note.ts`, `number-series.ts`; `A/tax/invoice.test.ts` | Kept |
| MoET, all | Invoice in Arabic with name, address, contacts, licence, tax number, items, prices | 2023-10-14 | [CR 66/2023][CR66] | Paper, print and online receipt in both languages (`e2e/guest-rest.spec.ts`); publishing needs Arabic names (`U/menu.ts`). Address, phone and licence print only when somebody filled them in | Partly |
| FTA, all | VAT on a mandatory service charge | in force | [guide][GUIDE] | `packages/core/src/tax.ts`; `packages/core/test/tax.test.ts` | Kept |
| FTA, all | Voluntary tip outside VAT | in force | [guide][GUIDE] | Tips sit on payments only; `A/ledger/domain/posting.test.ts` | Kept |
| FTA, all | Restaurant delivery fee taxed 5% | in force | [law][LAW] | `A/ordering/application/guest/send.ts`; `A/ordering/guest.test.ts` | Kept |
| FTA, all | Delivery apps: declare gross sale, commission, its VAT; who sells is a setting | in force | [paci][PACI] | `A/channels`, `A/tax/application/purchases.ts`; `A/tax/reverse-charge.test.ts` | Kept |
| FTA, all | Booking deposit: tax invoice at receipt, not taxed twice | not stated | [law][LAW] | Asked on Charges. "At receipt" gives an advance invoice that is taken back when used (`A/payments/application/deposit-invoices.ts`; `A/payments/tax-choices.test.ts`). Until answered, no invoice at receipt. A card chargeback does not move it | Partly |
| FTA, all | VAT on no-show and cancellation fees | in force | [VATP001][VATP001] | `A/payments/application/booking-money.ts`; `A/reservations/deposits.test.ts` | Kept |
| FTA, all | Voucher: a debt when sold, VAT when used | in force | [law][LAW] | `A/payments/application/value-sales.ts`; `A/payments/gift-cards.test.ts`. A card cannot be sold above its value | Kept |
| FTA, all | Free goods: AED 500 a person, AED 2,000 output tax, in 12 months | in force | [rule][DEEMED] | Register and warning on the VAT page (`A/tax/application/free-supplies.ts`; `A/tax/free-supplies.test.ts`). Typed by hand: comps at the till do not arrive in it, and nothing goes to the return | Partly |
| FTA, all | Staff meals: own reason at cost, monthly report, no automatic VAT | 2026-10-01 for the input side | [VATP005][VATP005] | Stock reason `staff_meal`. The till tender is now asked about on Charges (`A/tax/domain/staff-meal.ts`; `A/payments/tax-choices.test.ts`). Until answered it still charges VAT. No monthly staff-meal report was seen | Partly |
| FTA, all | VAT 201 boxes by emirate, drill-down to bills | in force | [Zoho][VAT201] | `A/tax/domain/vat-return.ts`, `W/pages/console/vat`; `A/tax/tax.test.ts`, `e2e/tax.spec.ts`. Box 2 is never filled and the page says so. Box order unverified | Kept |
| FTA, all | File and pay 28 days after the period | not stated | [Zoho][VAT201] | Alert a week before and when late (`reminders.ts`, `domain/periods.ts`; `deadlines.test.ts`). With nothing filed yet, calendar quarters are assumed | Kept |
| FTA, all | Large e-commerce sellers report by the customer's emirate | 2023-07-01 | [VATP033][VATP033] | No delivery emirate on a sale | Missing |
| FTA, all | Tax group: one return, sales inside disregarded | in force | [PwC][GROUP] | `A/tax/application/scope.ts`; `A/tax/entities.test.ts`, `e2e/entities.spec.ts` | Kept |
| FTA, all | Companies outside a group: VAT on stock moved | in force | [law][LAW] | Asked; valued at cost (`intercompany.ts`; `entities.test.ts`). The ledger does not post it; no e-invoice | Kept |
| FTA, all | Tax records 5 years, 2 more while a refund claim is open | 2026-04-01 | [MoF][RET] | Nothing is deleted. A period is marked on the VAT page while its refund claim is undecided, and the page says until when its records are kept (`T/retention.test.ts`, `AT/refund-claim.test.ts`, `e2e/ledger.spec.ts`) | Done |
| FTA, all | Corporate tax records 7 years; legal hold; full export; read-only auditor | in force | [law][LAW] | Records kept; hold and export in `A/operator`; `A/operator/leaving.test.ts`. Read-only auditor: the role "Accountant from outside" (`AT/outside-accountant.test.ts`, `e2e/outside-accountant.spec.ts`) | Done |
| FTA, all | Electronic records complete and reachable, system access included | 2026-07-30 | [FTA dec.][EREC] | Invoices only added; audit file (`A/tax/audit-file.test.ts`); an auditor signs in with the read-only "Accountant from outside" role (`AT/outside-accountant.test.ts`) | Done |
| FTA, all | VAT penalties | 2026-04-14 | [CD][PEN] | Nothing is shown | Not software |

## E-invoicing

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| MoF, all | Start dates by AED 50m revenue | 2027-01-01 / 07-01 | [MD 244][MD244] | `U/tax.ts` `EINVOICING`, `W/pages/console/einvoicing`; `A/tax/tax.test.ts` | Kept |
| MoF, all | Send within 14 business days | 2026-10-01 | [MD 197][MD197] | Holidays left out, alerts when due and overdue (`A/tax/application/einvoicing.ts`; `deadlines.test.ts`). An unconfirmed lunar holiday counts as a working day | Kept |
| MoF, all | Sales inside a VAT group excluded 24 months | 2027-01-01 | [MD 197][MD197] | Stock between companies is never sent | Kept |
| MoF, all | Consumer sales out; business and government in | in force | [MD 243][MD243] | Invoices with a buyer are queued; `tax.test.ts`, `e2e/tax.spec.ts`. Used-equipment sales are not sent. Any named buyer counts as a business | Partly |
| MoF, all | Individuals not registered for VAT are excluded | 2026-12 | [MD 269][MD269] | Same gap: a private person with a named invoice is queued | Missing |
| MoF, all | Keep the supplier's e-invoice to recover input VAT | in force | [law][LAW] | Received ones are stored and made into bills; purchases with VAT claimed and none behind them are listed on E-invoicing, Received (`AT/supplier-einvoice.test.ts`). Claiming is not blocked | Done |
| MoF, all | Send, status, receive and credit note through an accredited provider, one account per entity | 2027-01-01 | [MD 244][MD244] | Queue, retry and states are built. Only a test provider (`infrastructure/einvoice-provider.ts`); one account for all | Partly |
| MoF, all | Ask "personal or company" and take the buyer's details | 2027 | [PINT][PINT] | `W/features/ordering/company-form.tsx`; `e2e/tax.spec.ts` | Kept |
| MoF, all | Readiness check at setup | 2027 | [MD 244][MD244] | `einvoicing.ts`, page E-invoicing | Kept |
| MoF, all | Penalties; tell the provider of changed details | day after gazette | [CD 173][CD173] | Nothing shown, no reminder | Not software |
| OpenPeppol | PINT AE 1.0.5 fields and rules | 2026-11-17 | [PINT][PINT] | `A/tax/domain/einvoice.ts`, `ubl.ts`; `A/tax/einvoice.test.ts`. The OpenPeppol schematron 1.0.5 runs in CI over ten kinds of document (`pnpm check:einvoice`, `scripts/einvoice-rules.ts`). No other transaction type than normal, AED only, credit reasons A and C only, one HS or service code for everything, exempt lines held back (list in `docs/modules/tax.md`) | Partly |

## Fees and service charge

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| Dubai Municipality | 7% at hotels and alcohol-licensed restaurants | 2019-07-01 | [press][DXB] | `U/fees.ts`, owner confirms on Charges; `T/fees.test.ts` | Kept |
| DET, Dubai | 2026 fee relief, end unknown | 2026-04-01 | [Media Office][DXB26] | Charges takes the days of a relief (last day may be open); no fee is charged on them and it returns after (`AT/fee-rules.test.ts`, migration `3290`). Whether the venue has the relief is the owner’s answer | Done |
| DET, Dubai | Tourism Dirham | not stated | [Media Office][DXB26] | A fee on hotel room nights. Rooms are outside this product | Not software |
| DIFCA | 7% Authority Fee in place of the city fee; monthly statement | 2025-01-01 | [regulations][DIFC] | `U/fees.ts`, `A/tax/application/fee-statement.ts`; `T/fees.test.ts` | Kept |
| DCT, Abu Dhabi | No fee at hotel restaurants | 2023-09-01 | [Media Office][AUH] | No rule, so none is suggested; `T/fees.test.ts` | Kept |
| RAK | 7% destination fee; statement by the 14th | 2021-05-01 | [RAK law][RAK] | `U/fees.ts`, page Fee statement; `T/fees.test.ts`. No reminder of the 14th | Kept |
| Sharjah Municipality | 10% at hotels; due before the 16th; itemised; free food above a limit is charged | 2014 text | [guidelines][SHJ] | Rate, filing day, itemising, and the free food limit asked on Charges and worked out on the fee statement, at menu prices less VAT, from bills at the till (`AT/fee-rules.test.ts`). Not added into the statement totals | Done |
| Ajman, Fujairah, UAQ | Rate unverified: ask | not stated | [Skift][AJM] | `noDefault` in `U/fees.ts`; `A/tax/tax.test.ts` | Kept |
| all | Fee on service charge and VAT on fee: forced choice | not stated | [GCC][GCC] | `A/tax/application/fee-settings.ts`; `A/tax/tax.test.ts` | Kept |
| all | Fee engine by emirate, zone, outlet type, alcohol, authority, holidays | not stated | no link (01 3.4) | Dated settings per branch, the authority’s name on Charges and the statement, relief periods. Outlet type: inside a hotel or not; no rate was found that differs for a club or a hotel-operated outlet | Partly |
| DED, Dubai | Service charge off by default; warn outside hotel or free zone | unclear | [Gulf News][SC] | `U/tax.ts`, `fee-settings.ts`; `A/tax/tax.test.ts`. A warning to accept, not a block | Kept |
| all | Service charge rate on menu, QR checkout and bill | not stated | [Gulf News][SC] | Printed menu, QR menu and checkout show the rate (`A/ordering/consumer.test.ts`). The bill shows the amount, not the rate | Partly |

## Alcohol, excise, corporate tax, payments

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DM, Dubai | 30% alcohol fee is a cost, never a bill line | 2025-01-01 | [Bird & Bird][ALC] | By absence. It arrives in the supplier's price | Kept |
| Abu Dhabi | Alcohol levy unclear: cost only | unclear | no link (01 4) | By absence | Kept |
| FTA, all | Alcohol is not excise goods | in force | [CD 197][EXC] | By absence: no excise field | Kept |
| DET, DCT | Minimum drinking age 21 | 2022 | no link (01 4) | `U/safety.ts`, `U/nightlife.ts`; `A/ordering/id-check.test.ts`, `e2e/ordering.spec.ts` | Kept |
| RAKTDA, RAK | 18, the venue may keep 21 | 2026-01-01 | [press][RAKAGE] | One switch on night settings now covers door and till (`A/nightlife/index.ts`; `A/ordering/id-check.test.ts`) | Kept |
| Sharjah | Alcohol blocked | in force | no link (01 4) | `A/catalog/domain/checks.ts`, `A/compliance/application/serving.ts`; `A/catalog/catalog.test.ts` | Kept |
| DET, DCT, RAKTDA | Alcohol only with a licence number and unexpired date; expiry alerts | in force | no link (01 4) | An expired recorded licence stops sales. A branch marked licensed with no licence on file still sells | Partly |
| all | Alcohol flag, age prompt, no delivery or QR self-order without owner's yes, time rules | in force | no link (01 4) | Flag, prompt, dry days, hours; pick-up is asked (`id-check.test.ts`). Unanswered means allowed. QR table orders need no owner's yes. Modifiers have no alcohol flag | Partly |
| FTA, all | Excise never on the bill | 2026-01-01 | [CD 197][EXC] | By absence | Kept |
| FTA, all | Warn on a sweetened house drink sold sealed | 2026-01-01 | [CD 197][EXC] | Warning on the menu item, guessed from the name (`packages/core/src/sealed-drink.ts` and its test). The menu does not record how a drink is handed over | Partly |
| FTA, all | Corporate tax 0% to 375,000, 9% above, shown as an estimate | 2023-06-01 | [law][LAW] | `A/ledger/domain/corporate-tax.ts`; `A/ledger/reports.test.ts` | Kept |
| MoF, all | Small Business Relief up to AED 3m, to 2029, not for free zone persons | 2023 | [DLA Piper][SBR] | Same file; free zone question on the paper (`A/tax/deadlines.test.ts`) | Kept |
| FTA, all | Return and payment within 9 months | 2023 | [law][LAW] | Daily alert until marked filed (`A/ledger/application/planning.ts`; `deadlines.test.ts`). Calendar year assumed | Partly |
| FTA, all | Free zone: 0% only on qualifying income | 2023 | [law][LAW] | The business enters the qualifying part of each year’s profit (0%); the rest bears 9% from the first dirham (`ledger/reports.test.ts`). What qualifies and the conditions for keeping the status are not checked | Done |
| MoF, all | Audited accounts above 50m, free zone person or tax group | 2025 | [MD 84][MD84] | Marked on the paper from revenue and the two answers; `deadlines.test.ts`, `e2e/tax-law.spec.ts` | Kept |
| MoF, all | Alerts at AED 3m and 50m revenue | 2023 | [MD 84][MD84] | No alert | Missing |
| MoF, all | Accrual books; records 7 years | 2023 | [law][LAW] | Double entry ledger, only added to | Kept |
| CBUAE | Never hold funds; the venue is merchant of record; no pooled wallet or split payout | 2025-09-16 | [rulebook][CBUAE], [art. 62][ART62] | Each business uses its own gateway keys; `A/payments/gateways.test.ts`. Written legal advice is still needed | Kept |
| CBUAE | Stored value only at the business that issued it | in force | [art. 62][ART62] | Cards and credit belong to one company | Kept |
| MoET, CBUAE | No card surcharge | 2023-10-14 | [Gulf News][CARD] | By absence. No test | Kept |
| CBUAE | Aani and Jaywan as tender types | 2026-07 | no link (01 7.1) | Not in `PAYMENT_METHODS`: adding them widens events that older venue servers would reject | Missing |
| (product advice, not law) | Gateways with hosted checkout, signed webhooks, no card data | none | no link (01 7.2) | Ziina and Stripe written, never run against the real services. No N-Genius, Telr or Tap | Partly |

## Temperatures and record keeping

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DM Dubai; Sharjah transport | Chilled 5 C or less; Sharjah not below -3 C | 2013 | [Food Code][fc13], [manual][shjman] | `U/receiving.ts`, `U/safety.ts`; `A/compliance/food-code.test.ts`. The Sharjah start date in code is a placeholder | Kept |
| DM Dubai | Frozen -18 C or less | 2013 | [Food Code][fc13] | `U/safety.ts`, `receiving.ts`; `domain/calendar.test.ts` | Kept |
| DM Dubai; ADAFSA | Hot holding 60 C, hourly; Abu Dhabi 63 C, 2 h at most below it | current | [Food Code][fc13], [code 22][ad22] | Limits and the 2 h timer are in; `compliance.test.ts`. Default times cover 10 hours from noon, not all service | Partly |
| DM Dubai | Cook to 75 C | 2013 | [Food Code][fc13] | `A/compliance/domain/judge.ts`; `calendar.test.ts` | Kept |
| DM Dubai | Cool 60 to 20 C in 2 h, to 5 C in 4 more | 2013 | [Food Code][fc13] | `U/safety.ts` `COOLING`, `judge.ts`; `calendar.test.ts` | Kept |
| DM Dubai | Food made at room temperature: to 5 C in 4 h | 2013 | [Food Code][fc13] | Same; `calendar.test.ts` | Kept |
| DM Dubai | Reheat above 75 C within 1 h, never cool again | 2013 | [Food Code][fc13] | Second cooling of a reheated food is refused (`checks.ts`; `food-code.test.ts`). Matched by the typed name within 12 h; "new batch" overrides | Kept |
| DM Dubai | Hot food at 5 to 60 C: discard after 2 h | 2013 | [Food Code][fc13] | Timer and alert (`checks.ts`, `W/pages/pos/safety`; `food-code.test.ts`, `e2e/food-law.spec.ts`). Staff have to start it | Kept |
| DM Dubai | Cold high-risk food: discard after 4 h | 2013 | [Food Code][fc13] | Same timer | Kept |
| DM Dubai | Chilled ready-to-eat held over 6 h carries an expiry | 2013 | [Food Code][fc13] | Every chilled prep batch needs a use-by date (`A/stock/application/usage.ts`; `food-code.test.ts`). A date, not a time. There is no ready-to-eat flag, so this is stricter than the law | Partly |
| DM Dubai | Thaw in fridge or cold water, cook within 72 h | 2013, unsure | [Food Code][fc13] | Timer and a branch's own figure (`checks.ts` `thawRule`; `food-code.test.ts`) | Kept |
| DM Dubai | Delivery: hot 60, cold 5, 30 minutes unless kept controlled | 2022 | [GU63][gu63] | Over 30 minutes is flagged and recorded (`A/channels/application/drivers.ts`; `A/channels/drivers.test.ts`). Dubai, our own drivers only. Not courier riders. No temperature of food on the way | Partly |
| Federal | Traceability 5 years; 180 days short life; expiry plus 180 days | 2017 | [CR 26][cr26] | Batch records are only added and never purged. No test of the period | Kept |
| DM Dubai | Complaint file 1 year | 2013 | [Food Code][fc13] | Incidents are never deleted. No test | Kept |
| DM Dubai | Audit reports 4 years | 2013 | [Food Code][fc13] | Visits are never deleted. No test | Kept |
| none found | Temperature, cleaning and HACCP logs: 5 years by choice | none | no link (02 1.2) | Safety log is only added; `compliance.test.ts` | Kept |
| Federal | Employee file 2 years after leaving | 2022 | [DL 33][dl33] | No job or button deletes staff files. No test | Kept |
| DCT, Abu Dhabi | Alcohol records 5 years | 2021 | [circular 3][dct3] | Stock, ledger and alcohol lines are only added | Kept |
| TDRA | SMS consent proof 2 years, within 3 working days | not stated | [policy][tdrapol] | Consent history is only added and survives erasure; `A/guests/privacy.test.ts` | Kept |

## Licences, permits, people papers, CCTV

Each paper below is a line on Licences and permits with its record, expiry reminders and renewal (`A/compliance/application/items.ts`, `domain/calendar.ts`, `U/licences.ts`; `compliance.test.ts`, `T/compliance.test.ts`, `e2e/compliance.spec.ts`). "Listed" means that. Most have no test by name.

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DET, ADDED, SEDD | Trade licence, yearly | 2011 | [Law 13][law13], [TAMM][tammlic] | Listed | Kept |
| Free zones | Zone licence | not stated | no link (02 2.1) | Listed | Kept |
| DLD, DMT | Ejari or Tawtheeq | not stated | no link (02 2.1) | Listed | Kept |
| DM, ADAFSA, municipality | Food establishment permit | not stated | [code 29][ad29] | Listed. Yearly cycle is assumed | Kept |
| DM FoodWatch | Inspection grade A to C needed for permits | not stated | [FoodWatch][fw] | Grade kept per visit. A grade below C warns nowhere | Partly |
| DM, ADAFSA, municipality | Pork permit; no pork at a stand-alone Dubai restaurant | 2013 | no link (02 2.1) | Refused on live menus and bills (`A/compliance/application/serving.ts`; `AT/pork-permit.test.ts`) | Kept |
| DCD, ADCDA | Civil defence certificate | not stated | no link (02 2.1) | Listed | Kept |
| DCD, MOI | Hassantuk yearly; equipment replaced every 5 years | not stated | [DCD][dcd] | Listed. The 5 years is a note, no reminder | Partly |
| DCD, ADCDA | Fire system and hood contract | not stated | no link (02 2.1) | Listed | Kept |
| DCD, supplier | Gas certificate | not stated | no link (02 2.1) | Listed when there is gas | Kept |
| SIRA, MCC, police | CCTV approval and maintenance | not stated | [SIRA][sirar] | Listed | Kept |
| DET, DCT, RAKTDA | Alcohol licence, yearly | 2016 / 2021 | [Decree 1][d116], [circular 3][dct3] | Listed; expired stops sales; `compliance.test.ts` | Kept |
| DM, DMT | Shisha permit, yearly | not stated | [GU119][gu119] | Listed; expired stops shisha | Kept |
| RTA, DMT | Outdoor seating permit | not stated | [RTA][rta330], [TAMM][tammseat] | Listed | Kept |
| DET, DMT | Signboard permit | not stated | no link (02 2.1) | Listed | Kept |
| DET, DCT | Recurring entertainment permit | not stated | [DET][detact] | Listed; checked before an event; `nightlife.test.ts` | Kept |
| DET, DCT | Event and ticketing permits; licence valid 4 weeks before; performer details | not stated | [DET][dettix] | Permits checked at publish. The 4 weeks are not checked; performers are an uploaded file | Partly |
| DET, Dubai | ePermits account, yearly | not stated | no link (02 2.1) | Listed | Kept |
| EMRA, Music Nation | Music licence | collection postponed | [Khaleej Times][music] | Listed | Kept |
| Sharjah Municipality | Ramadan daytime permit | each season | [Sharjah 24][shjram] | Listed, and asked for before a takeaway order (see Ramadan) | Kept |
| Municipality, Sharjah | Extended or 24-hour permit; Ramadan and Eid extensions | not stated | no link (02 2.1) | No line for it | Missing |
| Municipality, Tadweer | Waste, oil, grease, pest and tank contracts with approved firms | not stated | [FoodWatch][fw] | Listed. No field for the approved firm | Partly |
| Municipalities, ADPHC | Health card, yearly | not stated | no link (02 2.2) | From the staff file; `AT/staff-to-compliance.test.ts` | Kept |
| DM Dubai | Person in charge, on every shift for high-risk food; replace in 30, certify in 45 days | 2013 | [Food Code][fc13], [GU64][gu64] | Certificate tracked. No rota warning per shift; no grace days | Partly |
| DM Dubai | Food safety refresher every 3 years, warn at 1 | not stated | [GU64][gu64] | 36 months tracked. No warning at 1 year | Partly |
| ADAFSA | Essential food safety training for all handlers | not stated | no link (02 2.2) | Listed, from the staff file | Kept |
| Sharjah Municipality | Every handler and 2 managers trained | not stated | [manual][shjman] | Listed. The two managers are not counted | Partly |
| RAK Municipality | Food safety in-charge all working hours, certificate at entrance | 2025-10 | [RAK][rakfsi] | Listed. Presence per shift is not checked | Partly |
| Ajman | Health supervisor | not stated | [Ajman][ajsup] | Listed | Kept |
| MOHRE, all | Work permit and insurance covering it; worker not charged | 2025-01-01 | [MR 504][mr504] | Both listed. Cover is not compared with the permit; no check that pay is not charged | Partly |
| MOHRE, all | Delivery rider permit | 2027-01-01 | [CR 174][cr174] | Dispatch blocked (`A/channels/domain/rules.ts`; `drivers.test.ts`, `e2e/channels.spec.ts`). A car fleet can switch it off | Kept |
| DM Dubai and others | Food transport vehicle permit | not stated | no link (02 2.2) | Listed. An unpermitted vehicle is not blocked | Partly |
| SIRA, Dubai | 31 days, 10 frames a second, areas incl. reception and alcohol areas, no sound | 2025 | [restaurants][sirar], [manual][sira25] | Note on the licence line. It leaves out 10 fps, reception and alcohol service and store | Partly |
| MCC, Abu Dhabi | Keep 30, 90 or 180 days by category | not stated | [UBM][ubm] | A note says to ask. The software holds no footage | Not software |
| Sharjah police, municipality | 30 days or 6 months (sources disagree) | 2020 | no link (02 2.3) | A note says not to delete without checking | Not software |
| Ajman, RAK, UAQ, Fujairah | CCTV period | none found | no link (02 2.3) | Approval is listed | Not software |

## Food safety system

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DM Dubai (FS1) | Records on FoodWatch | 2019 | [circular][fwcirc] | Excel and print. No FoodWatch layout and no public API | Partly |
| DM Dubai (FS2) | Records traceable to a person, server time, location where required | 2022 | [GU63][gu63] | Only added, no back-dating; `compliance.test.ts`. Location is the branch or equipment, no position | Partly |
| DM Dubai (FS3) | 4 to 5 temperatures a day, hourly hot, 4 receiving checks, every rejection recorded | current | [FoodWatch][fw] | Refused and doubtful goods now become records (`A/compliance/application/trace.ts`; `AT/supplier-deviations.test.ts`). Defaults give 3 fridge readings; no minimum of receiving checks | Partly |
| DM Dubai (FS4) | Approved suppliers only; block when lapsed | current | [FoodWatch][fw] | Lapsed licence warns, and blocks in Dubai until an approver says why (`U/suppliers.ts`; `supplier-deviations.test.ts`). No approval status field | Partly |
| DM Dubai (FS5) | Pest, grease, cleaning, illness and hygiene records | current | [FoodWatch][fw] | Checks for all of them. No per-person illness log, no contractor visit log | Partly |
| DM Dubai (FS6) | Tanks cleaned twice a year, inspected monthly | current | [GU17][gu17] | Both checks, neither can be looser (`U/safety.ts`; `food-code.test.ts`) | Kept |
| DM Dubai (FS7) | Grease trap cleaning, interval unsure | 2002 | [LO 8][lo8] | 14 days by default, the venue can change it | Kept |
| ADAFSA (FS8) | HACCP for all, critical limits, diary | current | [code 29][ad29] | Limits, actions, logs. No HACCP plan or hazard analysis | Partly |
| ADAFSA (FS9) | Zadna rating, 4 levels and QR, on display | 2023 | [ADAFSA][zadna] | Listed, grade is free text. No levels, no QR | Partly |
| Federal (FS10) | Trace lots, withdraw, recall, tell the authority | 2015 | [Law 10][fl10] | Block and recall (`trace.ts`; `AT/recall.test.ts`, `e2e/compliance.spec.ts`). No step for telling the authority | Partly |
| Federal (FS11) | Show how serious a breach is | 2015 | [Law 10][fl10] | Fines and prison on the alerts for failed checks, warm deliveries and overdue food (`U/penalties.ts`). The wording has no test of its own | Kept |
| DM Dubai (FS12) | Transparent Kitchen: register, act on a flag, repeat alert | 2027, no date | [Gulf News][tkgn] | A listed duty and the general queue. No flag intake, no three-repeat alert | Partly |
| MoHAP (FS13) | Sodium, sugar and fat caps for packaged food | 2026-10 to 2030 | [Gulf News][mohap] | A text duty only. No values per product | Partly |

## Menus

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DM Dubai (M1) | Printed Arabic and English; allergens and non-halal marked | 2013 | [Food Code][fc13] | `U/menu.ts`, `W/pages/print/menu`; `A/catalog/domain/rules.test.ts`, `e2e/catalog.spec.ts` | Kept |
| DM Dubai (M2) | Allergens shown or given | 2013 | [Food Code][fc13] | Guest menu, till and kitchen ticket. Ingredient allergens only warn; they do not mark the dish by themselves | Partly |
| DM Dubai (M3) | Non-halal apart, first page, sign, own station and utensils | 2013 | [Food Code][fc13] | Mixed section blocks publishing; pork last with a note; sign at `/print/sign/pork` (`e2e/food-law.spec.ts`). No pork station or flag in the kitchen | Partly |
| RAK (M4) | Bold PORK, ALCOHOL or NON HALAL, cooking alcohol included | 2024 | [RAK code][rakfc] | Bold in print and in the guest list. An ingredient does not mark the dish; somebody ticks it | Partly |
| DoH, Abu Dhabi (M5) | Calories on every menu, daily intake line, macros on request | 2027-06-01 | [Media Office][adcal] | Blocks publishing; print, online, intake line; `T/menu.test.ts`. No macros; calories are typed, not from the recipe | Partly |
| DoH, Abu Dhabi (M6) | Outlets under 6 months exempt; 5 approved tools; method per item | 2027-06-01 | [Media Office][adcal] | Opening date on the branch; method per item, warned when empty (`AT/calories.test.ts`). The list of tools is ours: the research names only SEHHI | Kept |
| DM Dubai (M7) | If shown: beside price, same size, 2000 and 1500 line, keep evidence | 2020-11 | [guide][dmcal] | Beside the price with the line. No store for evidence | Partly |
| DCT, Abu Dhabi (M8) | A healthy option per category, half of kids items, logo, approval | 2026-10-01 | [Aletihad][al7] | Warning only, now by the tourism licence answer (`T/menu.test.ts`). No kids share, logo or approval | Partly |
| DCT, Abu Dhabi (M9) | Table salt with 25% potassium chloride, proof kept | 2026-10-01 | [Aletihad][al8] | A text duty. No marked salt item or invoice link | Partly |
| QCC, Abu Dhabi (M10) | Nutri-Mark, optional | no date | no link (02 3.1) | No field | Missing |
| DM, GSO | Allergen list of 14, marking which are mandatory | 2013; GSO unknown | [schools][dmschool] | 14 in `packages/contracts/src/shared/food.ts`. No mandatory mark, no test of the list | Partly |

## Environment

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| MOCCAE | Plastic bags banned | 2024-01-01 | [MOCCAE][moccae] | Warned when ordering and receiving (`U/plastics.ts`; `T/plastics.test.ts`). Warned, not blocked, as for every ban below | Partly |
| MOCCAE | Cups, lids, cutlery, chopsticks, plates, straws, stirrers, foam boxes | 2026-01-01 | [MOCCAE][moccae] | Same, chopsticks added; `plastics.test.ts` | Partly |
| MOCCAE | Any bag under 50 microns, paper included | 2026-01-01 | [MOCCAE][moccae] | Thickness field and warning (`supplier-deviations.test.ts`, `plastics.test.ts`) | Partly |
| Dubai | Bags, then all single-use bags under 57 microns | 2024-01-01 / 06-01 | [Res. 124][ecr124] | Same; `plastics.test.ts` | Partly |
| Dubai | Stirrers, table covers, foam, straws, cotton buds | 2025-01-01 | [Res. 124][ecr124] | Same. No Dubai-date test | Partly |
| Dubai | Plates, containers, cups, lids; fines | 2026-01-01 | [Res. 124][ecr124] | Same; fine in the duty text | Partly |
| Abu Dhabi | Plastic bags; foam date unverified | 2022-06-01 | no link (02 6) | The federal date covers today | Partly |
| UAQ, Sharjah, Ajman, RAK | Earlier local bag bans | 2023 / 2024 | no link (02 6) | History only; the federal ban applies | Not software |
| all | Goods recycled in the UAE are exempt | 2024 | no link (02 6) | Recycled mark on the item stops the warning | Kept |
| all | Optional bag fee | none | no link (02 6) | No feature; only as an ordinary item | Missing |
| Federal | Big restaurants sort waste, food included | no date | no link (02 6) | Duty text and waste book with reasons. No fractions or weight report | Partly |
| Municipalities | Used oil: collector, date, litres, manifest | not stated | no link (02 6) | Log and photo (`A/compliance/application/oil.ts`; `food-code.test.ts`, `e2e/food-law.spec.ts`) | Kept |

## Alcohol, shisha and Ramadan

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| Federal (A1) | Check ID under 21; log who, when, document, result; no image | 2022 | no link (02 9) | `A/ordering/application/id-check.ts`; `id-check.test.ts`, `nightlife.test.ts` | Kept |
| Dubai, Abu Dhabi (A2) | Age 21; RAK configurable | RAK 2026 | [Visit Dubai][visit] | See minimum age above | Kept |
| Sharjah (A3) | No alcohol | in force | no link (02 9) | `serving.ts`; `compliance.test.ts` | Kept |
| DCT, Abu Dhabi (A4) | No free drinks, no several for one price, no all you can drink | 2021 | [circular 3][dct3] | Offers refused and set menus blocked (`A/catalog/application/promotions.ts`; `AT/drink-offers.test.ts`). Drink tokens, passes, packages and entry credit are not checked | Partly |
| DCT, Abu Dhabi (A5) | Records of alcohol bought, sold, stored; reports on request | 2021 | [circular 3][dct3] | Alcohol report (`A/compliance/application/alcohol.ts`; `AT/alcohol-report.test.ts`). Sales start with this version; stock is today's | Kept |
| DCT, Abu Dhabi (A6) | Licensed areas, trained staff, food available | 2021 | [circular 3][dct3] | Area rule (`A/ordering/licensed-area.test.ts`). No training check, no food rule | Partly |
| Dubai (A7) | No alcohol advertising; not on public menus by default | 2016 | [Decree 1][d116] | Campaigns blocked and online shop hides it (`A/guests/privacy.test.ts`, `e2e/guest-ordering.spec.ts`). Table QR and kiosk show it; offer names are not checked | Partly |
| DET, Dubai (A8) | Ramadan: nightclubs close, no live music | yearly | no link (02 9) | The venue types the dates; a DJ night then counts as not ready (`U/ramadan.ts`; `AT/ramadan.test.ts`). Nothing closes a nightclub | Partly |
| all (A9) | Calendar of no-alcohol days | yearly | no link (02 9) | `serving.ts`, Alcohol and shisha page; `compliance.test.ts` | Kept |
| Federal (S1) | No shisha under 18; sign; on premises only | 2014 | [CD 24][cd24] | 18+ check, never delivered, sign at `/print/sign/shisha`; `nightlife.test.ts` | Kept |
| Federal (S2) | Cafes 10:00 to 24:00; distance and size | 2014 | [CD 24][cd24] | Default hours in `serving.ts`; `compliance.test.ts`. Distance and size are a text duty | Kept |
| DM Dubai (S3) | Seat cap per zone; layout kept; no closed cabins | not stated | [GU118][gu118] | Cap per branch, not per zone (`A/nightlife/application/shisha.ts`; `nightlife.test.ts`) | Partly |
| Sharjah (S4) | Shisha banned | 2000 | no link (02 9) | `serving.ts`; `compliance.test.ts` | Kept |
| MR 136/2026 | Music fee by seats, cap 8,000 | postponed | [Khaleej Times][music] | A range in a note. No calculator | Partly |
| Sharjah Municipality | Ramadan: no dine-in by day; takeaway only with the AED 3,000 permit | yearly | [Sharjah 24][shjram] | Once hours are typed, dine-in is stopped, and food to take away (counter excepted, `takeaway`, `phone`, online shop, delivery) needs the permit (`serving.ts` `ramadanStop`; `ramadan.test.ts`). An order rung up on the counter or the kiosk counts as dine-in | Partly |
| Sharjah Municipality | AED 500 display: from 3 h before iftar, closed glass 100 cm | yearly | [Sharjah 24][shjram] | A note on the permit line. No time or cabinet rule | Partly |
| DXB, AUH | No daytime permit needed | 2021 | no link (02 2.1) | The permit rule is Sharjah only | Kept |
| MOHRE, all | Working day 2 h shorter in Ramadan | yearly | [u.ae][hours] | `A/people/domain/rota.ts`, `pay.ts`; `pay.test.ts` | Kept |
| Federal | Dates set by the moon | yearly | no link (02 10) | Estimates the owner can change (`U/holidays.ts`) | Kept |
| (venue practice) | Iftar sittings and forecasting | none | no link | Special sittings and forecast; `e2e/reservations.spec.ts` | Kept |

## Tourism, entertainment and consumers

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| DET, Dubai (T1) | Venue is stand-alone, hotel outlet or free zone | 2013 | [Decree 17][d17] | Branch fields used by fees and rules | Kept |
| DCT, Abu Dhabi (T2) | The tourism licence drives menu and alcohol rules | not stated | [handbook][dctman] | Healthy option follows the licence answer. Salt and alcohol rules do not ask it | Partly |
| DCT, Abu Dhabi (T3) | Under 21 not into bars or clubs | 2024 | [handbook][dctman] | `U/nightlife.ts`, `A/nightlife/application/door.ts`; `nightlife.test.ts`. ID asked only when "require ID" is on; the pass records the document, not the age | Kept |
| DCT, Abu Dhabi (T3) | National dress not admitted | 2024 | [handbook][dctman] | A "dress code" refusal reason exists. No prompt for this rule | Partly |
| DCT, Abu Dhabi (T4) | Performer and permit before an event is published | 2024 | [handbook][dctman] | Publish checks permits (`events.ts`; `nightlife.test.ts`). No performer record | Partly |
| DET, Dubai (T5) | No ticket sales without approval; permit number on the event | not stated | [DET][dettix] | Publish needs the permit. A ticket can still be sold on a draft night (`door.ts` `addEntry`). Number is not on the event | Partly |
| DCT, Abu Dhabi (T6) | Alcohol only in licence hours, extensions on request | per licence | [handbook][dctman] | One daily window (`serving.ts`; `compliance.test.ts`). No per-weekday hours or dated extension; empty means no limit | Partly |
| DET, Dubai (T7) | Closing time configurable, no default block | 2021 | no link (02 4) | Serving window is a setting | Kept |
| Federal (T8) | No religion, race or gender fields; fixed refusal codes | 2023 | no link (02 4) | `REFUSAL_REASONS` and door reasons; no such fields | Kept |
| MoE, all (C1) | Invoice in Arabic, cannot be turned off | 2020 | no link (02 5) | `receipt.tsx`, `documents.ts`, online receipt; `e2e/tax.spec.ts` | Kept |
| MoE, all (C2) | Required invoice content, unit, warranty | 2023-10-14 | [CR 66][CR66] | Content is printed. Nothing forces address or licence to be filled; no unit or warranty | Partly |
| MoE, all (C3) | Every mandatory charge shown before confirming | 2023-10-14 | [CR 66][CR66] | Rates at checkout; service and minimum charge on menus (`consumer.test.ts`). Fee not on the printed menu; charge amounts not listed before confirming | Partly |
| MoE, all (C4) | No card fee | 2023-10-14 | [CR 66][CR66] | By absence | Kept |
| DET, MoE (C5) | Service charge off by default, hotels or free zones, disclosed on menu and bill | 2010 / 2018 | no link (02 5) | Off, warned, shown on menus and bill. Allowed after a warning | Kept |
| none found (C6) | Minimum charge disclosed at booking, menu and bill | none | no link (02 5) | Booking page, QR menu, printed menu (`consumer.test.ts`, `e2e/law-people.spec.ts`). Not on the bill | Partly |
| DM Dubai (C7) | Printed menu on request | none | [Food Code][fc13] | `W/pages/print/menu` | Kept |
| DCCPFT, Dubai (C8) | Itemise food, delivery, service fee and tax before checkout | 2025 | [Caterer][dccpft] | Total and rates, not each amount | Partly |
| DCCPFT, Dubai (C8) | Refund undisclosed fees within 7 working days | 2025 | [Caterer][dccpft] | No flow or deadline | Missing |
| DCCPFT, Dubai (C8) | Tips go wholly to the rider | 2025 | [Caterer][dccpft] | Delivery card tips stay out of the pool and go to the rider; warned when the rider has no staff file (`A/people/application/payroll.ts`; `people.test.ts`) | Kept |
| MoE, all (C9) | Online seller shows licence, address, contacts, prices, terms, returns | 2023 | [DL 14][dl14] | Footer and two pages with the owner's words (`W/pages/guest/order/legal.tsx`; `consumer.test.ts`, `law-people.spec.ts`). Empty terms show "not written" and do not stop the shop | Kept |
| MoE, all (C9) | Detailed digital invoice | 2023 | [DL 14][dl14] | Online receipt and email; `e2e/guest-rest.spec.ts` | Kept |
| MoET, all (C10) | A marketplace answers for third-party sellers | not stated | [CR 166][cr166] | Matters only if the platform sells under its own brand | Not software |
| all (02 5) | Every void, refund and complaint logged with a reason | none | no link (02 5) | A reason is required; records are only added | Kept |

## Labour and payroll

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| MOHRE, all | 8 h a day, 48 h a week | 2022-02-02 | [u.ae][hours] | `U/labour.ts`, `rota.ts`; `pay.test.ts`, `people.test.ts` | Kept |
| MOHRE, all | At most 144 h in any 3 weeks | 2022-02-02 | [u.ae][hours] | Rota, suggestions and clocked days (`domain/hours.ts`; `hours.test.ts`). A venue server counts its own branch only | Kept |
| MOHRE, all | Overtime at most 2 h a day | 2022-02-02 | [u.ae][hours] | Same files and test. Warned, not blocked | Kept |
| MOHRE, all | Break after 5 hours in a row | 2022-02-02 | [u.ae][hours] | Planned and clocked; `hours.test.ts` | Kept |
| MOHRE, all | Overtime 1.25; 1.50 from 22:00 to 04:00 | 2022-02-02 | [DL 33][dl33], [CR 1][cr1] | `pay.ts`; `pay.test.ts` | Kept |
| MOHRE, all | Rest day worked: substitute day or half again | 2022-02-02 | [DL 33][dl33] | Paid by a setting. Substitute days owed are not tracked | Partly |
| MOHRE, all | Public holiday worked: substitute day or half of basic | 2022-02-02 | [DL 33][dl33] | Same | Partly |
| MOHRE, all | Gratuity on basic, 21 and 30 days, cap 2 years' pay | 2022-02-02 | [u.ae][eos] | `domain/gratuity.ts`; `pay.test.ts`. The /30 divisor is not a setting | Kept |
| MOHRE, all | Part-time gratuity by hours | 2022-02-02 | [CR 1][cr1] | Weekly contract hours over 48; `pay.test.ts` | Kept |
| MOHRE, all | Final pay within 14 days | 2022-02-02 | [DL 33][dl33] | Date shown and alert when late (`reminders.ts`; `people.test.ts`) | Kept |
| MOHRE, all | Annual leave 30 days; 2 a month from 6 months | 2022-02-02 | [DL 33][dl33] | `domain/leave.ts`; `pay.test.ts` | Kept |
| MOHRE, all | Sick leave 15, 30, 45 | 2022-02-02 | [DL 33][dl33] | Same | Kept |
| MOHRE, all | Maternity 45 full and 15 half | 2022-02-02 | [DL 33][dl33] | `leave.ts`. No test | Kept |
| MOHRE, all | Juveniles: 15 up, 6 h, not 19:00 to 07:00, no overtime, rest day or holiday | 2022-02-02 | [DL 33][dl33] | Under 15 refused; warnings on rota and attendance (`hours.test.ts`, `people.test.ts`). Warned, not blocked | Kept |
| MOHRE, all | Wages due on the 1st of the next month | 2026-06-01 | [MR 340][mr340] | `payroll.ts`, `reminders.ts`; `people.test.ts` | Kept |
| MOHRE, all | 85% of wages transferred on time | 2026-06-01 | [MR 340][mr340] | Transfers per person (`domain/wages.ts`; `wages.test.ts`, `people.test.ts`). The books see wages only when the whole month is paid | Kept |
| MOHRE, all | Measures at days 2, 5, 11, 16, 21 | 2026-06-01 | [MR 340][mr340] | An alert at each; 16 and 21 marked disputed; `wages.test.ts` | Kept |
| WPS agent, all | SIF: one record per employee, then the control record | not stated | [Zoho][sifz], [PME][sifp], [Axion][sifa] | `domain/wps.ts`; `pay.test.ts`, `e2e/people.spec.ts`. No bank has accepted a file | Kept |
| WPS agent, all | Variable pay records (EVP) | not stated | [Zoho][sifz] | All variable pay is one total | Missing |
| WPS agent, all | File name, ID lengths, IBAN checksum, count and total | not stated | [PME][sifp] | `wps.ts` and the people contract; `pay.test.ts` | Kept |
| WPS agent, all | Layout can be set per agent | not stated | [PME][sifp] | Only employer ID, routing code and reference. Layout is fixed | Missing |
| MOHRE, all (L1) | Keep leave types configurable | 2027-01-01 | [DL 23][dl23] | Day counts are dated rules; the kinds are a fixed list | Partly |
| MOHRE, all (L2) | Emirati minimum AED 6,000 | 2026-01-01 | [MOHRE][emw] | Warned at payroll; `pay.test.ts` | Kept |
| MOHRE, all (L3) | 50+ staff: 10% skilled Emiratis, fine per missing one | 2022 to 2026 | [u.ae][emir] | Figure on the staff page and alert at 50. Counted per company, not establishment; no yearly step or fine amount | Partly |
| MOHRE, all (L4) | 20 to 49 staff in listed sectors; alert at 20 and 50 | 2024 | [MR 455][mr455] | Sector question on payroll rules, alert (`people.test.ts`). Per company; the AED 96,000 and 108,000 are not shown | Partly |
| MOHRE, all (L5) | No outdoor work 12:30 to 15:00, 15 June to 15 September; riders only if they agree | yearly | no link (02 7) | Rota warning; dispatch and courier choice refuse without this year's yes (`A/channels/domain/rules.ts`; `drivers.test.ts`) | Kept |
| MOHRE, all (L6) | Rider permit; block dispatch | 2027-01-01 | [CR 174][cr174] | See rider permit above | Kept |
| MOHRE, all (L6) | Uniform, no backpack or passenger, approved vehicle system | 2027-01-01 | [CR 174][cr174] | A text duty only | Partly |
| RTA, Dubai (L7) | Rider certificate, age 21 to 55, bike up to 4 years, no fast lane | 2022 / 2025-11-01 | no link (02 7) | No rider birth date, certificate or vehicle age | Missing |
| ITC, Abu Dhabi (L7) | No bikes on 120 km/h roads; realistic time promises | 2026-05-15 | no link (02 7) | No notice or rule | Missing |
| MOHRE, all (L8) | Health insurance expiry per worker | 2025-01-01 | [MR 504][mr504] | Staff document with reminders; `people.test.ts` | Kept |
| none found (L9) | Clear tip pool, ledger per person, outside basic pay | none | no link (02 7) | `domain/share.ts`, payslips; `people.test.ts` | Kept |
| DCT, Abu Dhabi (L10) | Under 21 may not sell, serve or handle alcohol | 2021 | [circular 3][dct3] | Rota warns drink jobs; ordering refuses a signed-in under-21 in Abu Dhabi (`ordering.test.ts`). Only with a staff file and birth date; stock handling is not refused | Partly |
| MOHRE, all (L11) | Clock in and out with breaks, kept | none | no link (02 7) | `attendance.ts`; `people.test.ts`, `e2e/people.spec.ts` | Kept |

## Personal data and marketing

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| Federal (P1) | Build to PDPL | 2022-01-02 | [PDPL][pdpl] | See the rows below | Not software |
| AI and Data Authority (P2) | Breach contact can be set | 2026-06-14 | no link (02 8) | Settings, Personal data. Empty until typed | Kept |
| Federal (P3) | Consent by a clear action, logged | 2022-01-02 | [PDPL][pdpl] | `A/guests/application/consent.ts`; `privacy.test.ts` | Kept |
| Federal (P3) | Access, correct, erase, self-service | 2022 | [PDPL][pdpl] | Staff export and erase. No self-service; nothing for staff data | Partly |
| Federal (P3) | Delete or anonymise when the purpose ends | 2022 | [PDPL][pdpl] | Guests and old bookings, off until a period is set (`records.ts`, `A/reservations/application/retention.ts`; `A/guests/law.test.ts`). Not online orders, deliveries, inbox or staff files | Partly |
| Federal (P3) | Processing record, breach log and notices | 2022 | [PDPL][pdpl] | Settings, Personal data; `law.test.ts`, `e2e/law-people.spec.ts`. Notices are sent by hand | Kept |
| Federal (P4) | Separate explicit consent for allergies | 2022 | [PDPL][pdpl] | Guest profile, online booking, and an online order whose note matches allergy words (`consumer.test.ts`). Partner, staff and chat entries are not asked | Partly |
| Federal (P4) | Allergy fields encrypted | 2022 | [PDPL][pdpl] | Sealed on the guest profile. Plain on bookings, inbox bookings and orders | Partly |
| Federal (P4) | Kitchen sees only the order's allergens; never marketing | 2022 | [PDPL][pdpl] | Permission `guests.health`; `privacy.test.ts` | Kept |
| Federal (P5, P6) | Host personal data in the UAE by default; region setting | 2019 / 2022 | no link (02 8) | No setting or default | Missing |
| DIFC, ADGM (P7) | Own privacy regime; ADGM 72 hour notice | 2025-07-15 | no link (02 8) | The zone field changes nothing in privacy | Missing |
| TDRA (P8) | Prior consent with time, wording, channel | TDRA rules | [FAQ][tdra] | `consent.ts`, checked again at send; `privacy.test.ts` | Kept |
| TDRA (P8) | Free opt-out in every message | TDRA rules | [FAQ][tdra] | `A/guests/domain/marketing.ts` and its test | Kept |
| TDRA (P8) | Only 07:00 to 21:00 | TDRA rules | [FAQ][tdra] | `campaigns.ts`, `A/inbox/application/delivery.ts`; `inbox.test.ts` | Kept |
| MoE, TDRA (P9) | Marketing 09:00 to 18:00 by default | 2024-08-27 | [CR 56][cr56] | `marketing.ts`; its test | Kept |
| MoE, TDRA (P9) | Prior approval | 2024-08-27 | [CR 56][cr56] | The owner ticks that it was given | Kept |
| MoE, TDRA (P9) | Limits on how often | 2024-08-27 | [CR 56][cr56] | One a day; weekly cap 2, up to 7; `privacy.test.ts` | Kept |
| MoE, TDRA (P9) | Check the Do Not Call Register | 2024-08-27 | [CR 56][cr56] | Own list, typed or imported, applied to sends, calls, app offers and downloads (`law.test.ts`). No link to the official register | Partly |
| MoE, TDRA (P9) | Calls 09:00 to 18:00, once a day, twice a week unanswered | 2024-08-27 | [CR 56][cr56] | Call log that refuses (`calls.ts`; `law.test.ts`). A call dialled outside the system is not seen | Kept |
| MoE, TDRA (P9) | Notice of call recording | 2024-08-27 | [CR 56][cr56] | Recording off by default with a warning. No notice is played | Partly |
| TDRA (P10) | "AD-" before a marketing SMS sender | TDRA | no link (02 8) | `delivery.ts`; `inbox.test.ts` | Kept |

## Rules only the code or research 03 states

| Authority, emirate | Rule | Start | Source | Where it is kept, and what is missing | Status |
| --- | --- | --- | --- | --- | --- |
| MOHRE, all | Limits on deductions from pay | 2022-02-02 | [DL 33][dl33] | `U/labour.ts` (marked unverified), `pay.ts`; `pay.test.ts` | Kept |
| GPSSA, GCC | National pension deductions | not stated | no link | `pay.ts`; rates are left to the owner; `pay.test.ts` | Kept |
| MOHRE, all | Parental and bereavement 5 days, probation 6 months | 2022-02-02 | no link | `A/people/application/leave.ts`. No test | Kept |

## 1. Counts

| Area | Kept | Partly | Missing | Not software | Rows |
| --- | --- | --- | --- | --- | --- |
| VAT and invoices | 21 | 12 | 2 | 1 | 36 |
| E-invoicing | 5 | 4 | 1 | 1 | 11 |
| Fees and service charge | 7 | 4 | 0 | 1 | 12 |
| Alcohol, excise, corporate tax, payments | 14 | 6 | 2 | 0 | 22 |
| Temperatures and record keeping | 16 | 3 | 0 | 0 | 19 |
| Licences, permits, people papers, CCTV | 21 | 11 | 1 | 3 | 36 |
| Food safety system | 3 | 10 | 0 | 0 | 13 |
| Menus | 2 | 8 | 1 | 0 | 11 |
| Environment | 2 | 8 | 1 | 1 | 12 |
| Alcohol, shisha and Ramadan | 12 | 8 | 0 | 0 | 20 |
| Tourism, entertainment and consumers | 12 | 9 | 1 | 1 | 23 |
| Labour and payroll | 23 | 7 | 4 | 0 | 34 |
| Personal data and marketing | 12 | 6 | 2 | 1 | 21 |
| Rules only the code or research 03 states | 3 | 0 | 0 | 0 | 3 |
| **All** | **153** | **96** | **15** | **9** | **273** |

A few rules stand in two areas (rider permit, drinking age, invoice in Arabic), because each area reads them differently. The count is of table rows, not distinct laws.

## 2. Still missing or partly done, and buildable by us

Ordered by legal risk: first what breaks the law in daily trading, then money and fines, then records and papers.

1. **Sharjah Ramadan: counter and kiosk count as dine-in.** Food to take away must be rung up as takeaway. (Online and phone orders with the permit were refused; that is put right.)
2. **Alcohol can go out where it should not.** A licensed flag with no licence on file sells. Unanswered "pick-up" means allowed. QR table and kiosk ordering need no owner's yes. Abu Dhabi packages, tokens, passes and entry credit are not checked for free drinks.
3. **Allergy data.** Partner, staff and chat entries keep allergies without a separate yes. Bookings, inbox bookings and orders hold them unencrypted.
4. **Personal data.** Retention misses online orders, deliveries, inbox and staff files. No self-service. No UAE hosting default. No DIFC or ADGM regime.
5. **Person-in-charge staffing.** No rota warning for the Dubai person in charge, the RAK food safety in-charge or the two Sharjah managers.
6. **Food on the way.** Courier riders are not watched. No temperatures. Fridge defaults give 3 readings, not 4 to 5; hot holding covers 10 hours.
7. **Dish marks.** Ingredient allergens, pork and alcohol do not mark the dish by themselves. No pork station in the kitchen.
8. **VAT.** No 5-year ageing of credit. Free goods are typed by hand. Individuals are queued as e-invoices; used-equipment sales are not. No delivery emirate.
9. **Consumer law.** No 7-day refund flow. Fee missing on the printed menu. Minimum charge not on the bill. Online receipt lacks line unit price and VAT.
10. **Abu Dhabi menus** (calories start 1 June 2027). Macros, calories from recipes, kids share of healthy options, approvals, salt proof.
11. **Riders.** Certificate, age and vehicle age register.
12. **Events.** Tickets on a draft night, performer records, the 4-week licence check.
13. **Records and access.** Read-only auditor role, refund-claim mark, authority step in a recall.
14. **Smaller.** EVP records, SIF layout per bank, substitute days owed, Sharjah free food threshold, plastic block in place of a warning, bag fee, HACCP plan, Zadna levels, revenue alerts, Aani and Jaywan.

**Browser journeys.** `CLAUDE.md` asks for one per screen. None was reported or seen for: licence warning, Ramadan card, thawing rule, plastic thickness and warnings, calorie method, opening date, 30-minute switch, guest-menu marks, attendance badges, payroll transfers, drivers, rota warnings, call log, guest-ordering consent.

## 3. Waits for someone outside

| What | Who |
| --- | --- |
| A real e-invoicing provider, its API, one account per company | An accredited provider (ASP) and the owner's contract |
| Sending records, supplier status and grades | Dubai Municipality (FoodWatch); ADAFSA (Zadna QR) |
| Transparent Kitchen flags | Dubai Municipality |
| Delivery-app and courier connections | Talabat, Deliveroo, Careem, Keeta, courier firms |
| Live card gateways, Aani, Jaywan | Gateway companies and merchant accounts |
| Official do-not-call register | TDRA |
| A wage file the bank accepts | The client's WPS agent |
| Rider vehicle system | MOHRE and the transport authorities |
| Hosting inside the UAE | A hosting provider |
| Legal texts the research could not open (every UAE site was blocked) | Somebody with access to `mof.gov.ae`, `tax.gov.ae`, `uaelegislation.gov.ae`, `dm.gov.ae`, `mohre.gov.ae`, `dct.gov.ae` |
| 2027 Ramadan circulars and holiday dates | DET, Sharjah Municipality, the government announcements |
| MR 340 annex, DCT circulars 7 to 9, Food Code 2.0, official SIF guide | MOHRE, DCT, Dubai Municipality, WPS agent |

## 4. For a lawyer or tax agent to confirm

"Asked on" names the screen where the business answers. "Not asked" means the system takes a fixed reading.

| Reading the system takes | Asked on |
| --- | --- |
| Whether and at what rate a municipality fee is due, Dubai relief included | Charges (`/settings/charges`) |
| Fee on the service charge; VAT on the fee | Charges |
| Service charge outside a hotel or free zone | Charges, warning |
| VAT on a bill paid wholly as staff meal (until answered: charged) | Charges |
| Tax invoice for a deposit at receipt (until answered: none) | Charges |
| Who the VAT seller is on delivery-app orders | Delivery apps, account setup |
| Tax group; VAT on stock between companies | Money, VAT (`/money/vat`) |
| Qualifying Free Zone Person (a yes taxes all profit at 9%); tax group for audit | Money, Accounts, Corporate tax |
| Phone or website pick-up may carry alcohol (until answered: yes) | Compliance, Alcohol and shisha |
| Ramadan dates, dine-in hours, no live music | Compliance, Alcohol and shisha |
| Alcohol serving hours and dry days | Compliance, Alcohol and shisha |
| Thawed food cooked within 72 hours | Compliance, Food safety |
| RAK drinking age 18 (until switched: 21); whether the door asks for ID | Night settings |
| Rider permit needed (car fleets), summer midday ban, actively kept temperature | Drivers |
| Rest day and holiday pay choice; tips through payroll; listed Emirati sector; pension rates | Team, Payroll rules |
| How long guest and booking data is kept; whom to tell of a breach | Settings, Personal data |
| Terms, return rules, minimum charge | Settings, Guest ordering |
| The whole VAT of a cash purchase over the limit is lost, not only the excess | Not asked |
| VAT worked out per group, not per line | Not asked |
| One HS or service code for all food (is a meal goods or a service) | E-invoicing page, one for all |
| Corporate tax period is the calendar year | Not asked |
| Filing periods are calendar quarters until one is filed | Not asked |
| VAT 201 box order; box 2 empty; audit file layout | Not asked |
| Sharjah -3 C and several limits start on placeholder dates | Not asked |
| Abu Dhabi under-21 jobs include waiter, cashier, storekeeper, supervisor | Not asked |
| Gratuity divisor of 30; juvenile, deduction, probation and family leave figures | Not asked |
| Wage measures at day 16 and day 21 | Not asked, marked disputed |
| The list of Abu Dhabi calorie tools, and whether free-drink rules still apply to brunch | Not asked |
| Allergy words decide when online consent is asked | Not asked |
| Whether restaurant allergy notes fall under the health data law (hosting, 25 years) | Not asked |
| Which allergens are mandatory | Not asked |
| Warnings, not blocks, are enough for working hours, plastics and service charge | Not asked |

## 5. Behaviour changed in modules, to tell their owners

| Module | What is different now |
| --- | --- |
| ordering | Refuses pork without a Dubai permit; stops orders in Sharjah Ramadan hours; refuses alcohol from an under-21 in Abu Dhabi; asks the ID at the branch's age (RAK); an online order whose note mentions an allergy needs `healthConsent`; public shop info carries licence, email and the consumer notice |
| reservations | Online booking with allergies needs `healthConsent`, so other clients of that endpoint must send it; a nightly job removes names, numbers and notes from old bookings |
| catalog | Abu Dhabi: free and multi-drink offers are refused, and existing ones no longer apply; such set menus and pork without permit block publishing; calorie method field; printed menu carries service and minimum charge |
| purchasing | Dubai: a lapsed supplier licence blocks ordering and receiving without an approver's reason; Sharjah refuses too-cold goods without a note; new event `purchasing.goods_deviation` |
| stock | A chilled prep batch needs a use-by date; packaging has a thickness field |
| tax | A staff-meal bill can carry no VAT; advance invoices exist and only payments may credit them; cash limit counted per legal entity and cancelled expenses give the cash back; e-invoice due dates skip holidays; new daily deadline alerts |
| payments, ledger | Deposit invoices; an advance invoice taken back returns the money to deposits in the books; `ledger.expense_recorded` has an optional `cancelsSourceId`; corporate tax answers and alert |
| channels | Dispatch refuses at summer midday without consent; new event `channels.delivery_overtime`; driver pay shows tips |
| people | Under 15 cannot be saved; wages recorded per person, paid only when nobody is short; delivery card tips leave the pool; new alerts for late wages, final pay and Emiratisation |
| guests, inbox | Do-not-call numbers leave downloads and app offers; call log; retention job; processing record and breach log |
| compliance | Holding and thawing timers; reheated food cannot be cooled; monthly tank inspection in the routine plan; `mayServe` asks about phone and web pick-up; alcohol sales are copied from tax events |
| identity | Branch has an opening date |

**Notes that are out of date.** `docs/modules/tax.md` still says working-day deadlines skip weekends but not public holidays. They skip both.

[LAW]: https://mof.gov.ae/wp-content/uploads/2025/12/Federal-Decree-Law-No.-8-of-2017-and-amendments-en-3.12.25.pdf
[FTAREG]: https://tax.gov.ae/en/taxes/Vat/vat.topics/registration.for.vat.aspx
[VATP020]: https://solvefortax.com/legislation/190
[PWC26]: https://www.pwc.com/m1/en/services/tax/me-tax-legal-news/2025/uae-significant-legislative-updates-tax-procedures-vat-excise-tax-laws.html
[CD149]: https://taxnews.ey.com/news/2026-1988-uae-amends-vat-executive-regulations
[MD256]: https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-256-of-2026-On-the-Financial-Threshold-and-Controls-Relating-to-Disallowance-of-Input-Tax-Recovery-Where-the-Consideration-is-Paid-or-Intended-to-be-Paid-in-Cash-en.pdf
[ER]: https://mof.gov.ae/wp-content/uploads/2026/10/Cabinet-Decision-No.-52-of-2017-of-the-Executive-Regulation-of-Federal-Decree-Law-No-8-of-2017-and-its-amendments_En.pdf
[CR66]: https://www.moet.gov.ae/documents/20121/0/CabinetDecision_66_2023_pdf.pdf/01f05bd9-a15b-b353-b297-f834152e1c3a?t=1715053584650
[GUIDE]: https://solvefortax.com/legislation/356
[PACI]: https://paci.ae/blogs/vat-return-filing-for-restaurants-uae/
[VATP001]: https://solvefortax.com/legislation/149
[DEEMED]: https://solvefortax.com/uae-vat/deemed-supply
[VATP005]: https://solvefortax.com/legislation/153
[VAT201]: https://www.zoho.com/ae/books/vat/guides/vat-returns-uae.html
[VATP033]: https://solvefortax.com/legislation/200
[GROUP]: https://taxsummaries.pwc.com/united-arab-emirates/corporate/group-taxation
[RET]: https://mof.gov.ae/en/news/ministry-of-finance-announces-amendments-to-tax-procedures-executive-regulations-effective-april-2026/
[EREC]: https://solvefortax.com/legislation/290
[PEN]: https://mof.gov.ae/wp-content/uploads/2025/11/Cabinet-Decision-No.-40-of-2017-and-its-amendments-v14.11.25.pdf
[MD244]: https://mof.gov.ae/wp-content/uploads/2025/09/Ministerial-Decision-No.-244-of-2025-on-the-Implementation-of-the-Electronic-Invoicing-System.pdf
[MD197]: https://mof.gov.ae/wp-content/uploads/2026/10/Ministerial-Decision-No.-197-of-2026-%E2%80%93-Amending-Certain-Provisions-of-Ministerial-Decision-No.-243-of-2025-on-the-Electronic-Invoicing-System_En.pdf
[MD243]: https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-243-of-2025-and-its-amendments-%E2%80%93-Consolidated-version-En.pdf
[MD269]: https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-269-of-2026-amending-MD-No.-243-of-2025-En.pdf
[CD173]: https://solvefortax.com/legislation/295
[PINT]: https://docs.peppol.eu/poac/ae/pint-ae/bis/
[DXB]: https://gulfnews.com/business/tourism/july-1-deadline-for-dubai-hotels-to-cut-municipality-fee-1.2238010
[DXB26]: https://www.mediaoffice.ae/en/news/2026/may/21-05/hamdan-bin-mohammed
[DIFC]: https://assets.difc.com/v1/media/edge/images/dubaiintern0078-difcexperie96c5-production-3253/media/project/difcexperiences/difc/difcwebsite/documents/difc_docs/operating-regulations_2018_revised-2025-old.pdf
[AUH]: https://www.mediaoffice.abudhabi/en/tourism/department-of-culture-and-tourism-abu-dhabi-revises-hotel-fees-to-foster-investment-in-hospitality-sector/
[RAK]: https://www.rak.ae/wps/portal/rak/legislative-committee/legislation-search/
[SHJ]: https://portal.shjmun.gov.ae/en/Education/Documents/Guidelines%20of%20the%20regulations%20eng%20.pdf
[AJM]: https://skift.com/2026/04/28/bahrain-gives-travel-a-grace-period-on-fees/
[GCC]: https://solvefortax.com/legislation/123
[SC]: https://gulfnews.com/uae/government/10-service-fee-in-some-dubai-restaurants-legal-1.1704402
[ALC]: https://www.twobirds.com/en/insights/2025/reinstatement-of-alcohol-sales-tax-in-dubai-in-2025
[RAKAGE]: https://www.hoteliermiddleeast.com/news/ras-al-khaimah-cuts-legal-drinking-age-to-18
[EXC]: https://mof.gov.ae/wp-content/uploads/2025/12/Cabinet-Decision-No.197-of-2025-on-Excise-Goods-Excise-Tax-Rates-and-the-Methods-of-Calculating-the-Excise-en-11.12.25.pdf
[SBR]: https://www.dlapiper.com/en/insights/publications/gulf-tax-insights/2026/gulf-tax-insights-august-2026/uae-extends-corporate-tax-relief-for-small-businesses
[MD84]: https://mof.gov.ae/wp-content/uploads/2025/04/Ministerial-Decision-No.-84-of-2025-on-Audited-Financial-Statements.pdf
[CBUAE]: https://rulebook.centralbank.ae/en/rulebook/exclusions-0
[ART62]: https://rulebook.centralbank.ae/en/rulebook/article-62-carrying-licensed-financial-activities-through-emerging-technologies
[CARD]: https://gulfnews.com/uae/uae-charging-fee-on-card-payments-not-allowed-1.1329636
[fc13]: https://dmpmedia.dm.gov.ae/uploads/2024/10/Food-Code-2013-English.pdf
[fw]: https://foodwatch.dm.gov.ae/
[fwcirc]: https://dmpmedia.dm.gov.ae/uploads/2020/03/Foodwatch-circular.pdf
[gu63]: https://dmpmedia.dm.gov.ae/uploads/2022/12/DM-FSD-GU63-Requirements-for-food-transportation-and-delivery-vehicles-guidelines-3.pdf
[gu64]: https://dmpmedia.dm.gov.ae/uploads/2022/12/DM-FSD-GU64-Requirements-for-Integrated-Training-Management-System-for-Food-Establishments-1.pdf
[gu17]: https://dmpmedia.dm.gov.ae/uploads/2025/02/DM-HSD-GU17-DW2_Technical-Guidelines-for-Quality-of-Unbottled-Drinking-Water_V1.pdf
[gu118]: https://dmpmedia.dm.gov.ae/uploads/2022/09/Technical-Guideline-for-Compliance-of-Designated-Smoking-Areas-in-the-Emirate-of-Dubai-DM-HSD-GU118-SSP2_V_6.pdf
[gu119]: https://dmpmedia.dm.gov.ae/uploads/2025/01/DM-HSD-GU119-IAQ_Technical-Guidelines-for-Indoor-Air-Quality-for-Healthy-Life_V2.pdf
[dmcal]: https://dmpmedia.dm.gov.ae/uploads/2021/04/Guide-for-Calorie-Declaration-in-Food-Establishments-v30-22-Nov-2020.pdf
[dmschool]: https://dmpmedia.dm.gov.ae/uploads/2020/11/Guidelines-and-Requirements-for-Food-and-Nutrition-in-Schools-in-Dubai.pdf
[lo8]: https://dlp.dubai.gov.ae/Legislation%20Reference/2002/Local%20Order%20No.%20(8)%20of%202002%20Concerning%20Sewerage,%20Irrigation,%20and%20Water.html
[ad22]: https://www.adafsa.gov.ae/CMS/Guidelines/LOCAL%20restaurant%20Chain%2022.pdf
[ad29]: https://www.adafsa.gov.ae/CMS/Guidelines/292019.pdf
[zadna]: https://www.adafsa.gov.ae/en/mediahub/news/Pages/Evaluation-Zadna.aspx
[shjman]: https://portal.shjmun.gov.ae/SiteAssets/Education/PDF/Food_Control_Manual.pdf
[shjram]: https://sharjah24.ae/en/Articles/2026/02/10/KMR13
[rakfc]: https://mun.rak.ae/wp-content/uploads/2024/09/8-FCS-Requirements-for-Food-Establishments-FOOD-CODE.pdf
[rakfsi]: https://mun.rak.ae/home/open-data/rules-regulations/public-health-administration/
[ajsup]: https://www.am.gov.ae/en/services/health-supervision-staff-accreditation-request/
[cr26]: https://uaelegislation.gov.ae/en/legislations/1160
[fl10]: https://uaelegislation.gov.ae/en/legislations/1161
[tkgn]: https://gulfnews.com/business/gitex-2026-dubai-restaurant-kitchens-to-go-under-ai-watch-from-2027-1.500776543
[mohap]: https://gulfnews.com/uae/health/uae-sets-up-to-dh500000-fine-for-food-exceeding-salt-sugar-limits-1.500700497
[adcal]: https://www.mediaoffice.abudhabi/en/health/healthy-living-and-abu-dhabi-registration-authority-introduce-menu-labelling-policy-to-support-informed-consumer-choices/
[al7]: https://en.aletihad.ae/news/uae/4684084/abu-dhabi-makes-healthy-menu-options-mandatory-at-hotel-rest
[al8]: https://en.aletihad.ae/news/uae/4687372/abu-dhabi-requires-hotel-restaurants-to-swap-table-salt-for
[dct3]: https://dct.gov.ae/DataFolder/Circulars/Circular%203_2021%20_Standards%20to%20enable%20licensing%20of%20alcoholic%20beverages%20in%20Abu%20Dhabi.pdf
[dctman]: https://dct.gov.ae/DataFolder/Licensing%20Handbook.pdf
[law13]: https://dlp.dubai.gov.ae/Legislation%20Reference/2011/Law%20No.%20(13)%20of%202011.html
[tammlic]: https://www.tamm.abudhabi/en/life-events/business/ManageyourLicencescertificates/Commerce-Industry/requestforrenewalofeconomiclicence
[tammseat]: https://www.tamm.abudhabi/en/life-events/business/culture-tourism/events-entertainment/RequesttoRenewaPermitforTemporaryOutdoorSeating
[rta330]: https://www.rta.ae/wps/portal/rta/ae/home/rta-services/service-details?serviceId=330
[dcd]: https://www.dcd.gov.ae/portal/en/e-services/service-smart-dubai-dubai-civil-defence
[detact]: https://www.dubaidet.gov.ae/en/our-services/for-consumers-and-students/apply-for-an-activity-permit
[dettix]: https://www.dubaidet.gov.ae/en/our-services/for-consumers-and-students/apply-to-sell-event-tickets
[d17]: https://dlp.dubai.gov.ae/Legislation%20Reference/2013/Decree%2017%20of%202013.html
[d116]: https://dlp.dubai.gov.ae/Legislation%20Reference/2016/Decree%20No.%20(1)%20of%202016%20Approving%20Fees%20and%20Fines%20of%20Government%20Entities%20in%20the%20Emirate%20of%20Dubai.html
[sirar]: https://www.sira.gov.ae/assets/download/bddff248/Security%20Conditions%20and%20Requirements%20of%20Restaurants.pdf.aspx
[sira25]: https://dlp.dubai.gov.ae/Legislation%20Reference/2025/Administrative%20Resolution%20No.%20(13)%20of%202025%20System%20Manual.html
[ubm]: https://www.ubm.ae/news/admcc-cctv-requirements-abu-dhabi
[cr166]: https://www.moet.gov.ae/en/consumer-protection-legislations
[dl14]: https://www.moet.gov.ae/en/web/guest/laws
[dccpft]: https://www.caterermiddleeast.com/news/dubai-issues-new-guidelines-for-online-food-delivery-platforms-and-partner-restaurants
[moccae]: https://moccae.gov.ae/en/media-center/news/16/12/2025/uae-advances-global-climate-leadership-at-g20-ecswg-ministerial-meeting-launches-agri-business-97e1d
[ecr124]: https://dlp.dubai.gov.ae/Legislation%20Reference/2023/Executive%20Council%20Resolution%20No.%20(124)%20of%202023%20Regulating%20the%20Use%20of%20Single-use%20Products.html
[mr340]: https://www.mohre.gov.ae/assets/download/105a9133/Ministerial%20Resolution%20No.%200340%20of%202026.pdf.aspx
[hours]: https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/working-hours
[eos]: https://u.ae/en/information-and-services/jobs/sector-of-employment/employment-in-the-private-sector/end-of-service-benefits-for-employees-in-the-private-sector
[dl33]: https://uaelegislation.gov.ae/en/legislations/1541/download
[cr1]: https://uaelegislation.gov.ae/en/legislations/1547/download
[dl23]: https://www.mohre.gov.ae/en/media-center/news/17/12/2026/uae-government-issues-federal-decree-law-amending-certain-provisions-of-federal-decree-law
[emw]: https://www.mohre.gov.ae/en/media-center/news/31/12/2025/mohre-raises-minimum-wage-for-emiratis-in-the-private-sector-to-aed-6000-per-month-effective-1
[emir]: https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/emiratis-employment-in-private-sector
[mr455]: https://www.mohre.gov.ae/assets/download/5e3f93f6/Ministerial%20Resolution%20No.%20455%20of%202023_638945684757690218.pdf.aspx
[mr504]: https://mohre.gov.ae/assets/download/22d1c7aa/Ministerial%20Resolution%20No.%20504%20of%202026%20Concerning%20the%20Procedures%20or%20Subscribing%20to%20Health%20Insurance%20for%20Workers%20Employed%20by%20Private%20Sector%20Establishments%20and%20Domestic%20Workers.pdf.aspx
[cr174]: https://uaelegislation.gov.ae/en/legislations/4658
[sifz]: https://www.zoho.com/en-ae/payroll/academy/compliance/wps-sif-file-format.html
[sifp]: https://payrollmiddleeast.com/wps-sif-file-format-uae/
[sifa]: https://axionerp.co/blog/wps-sif-file-format-guide
[pdpl]: https://uaelegislation.gov.ae/en/legislations/1972/download
[tdra]: https://tdra.gov.ae/en/FAQs
[tdrapol]: https://tdra.gov.ae/-/media/About/regulations-and-ruling/EN/cellular-phone-spam-regulatory-policy-English.ashx
[cr56]: https://uaelegislation.gov.ae/en/legislations/2519/download
[visit]: https://www.visitdubai.com/en/plan-your-trip/practical-information
[cd24]: https://uaelegislation.gov.ae/en/legislations/1205/download
[music]: https://www.khaleejtimes.com/business/new-uae-music-fees-businesses-to-pay-from-dh1500-to-dh50000-a-year
