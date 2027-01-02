# UAE tax, fees, invoicing and payment rules for an F&B platform

Status date: 2027-01-01. Engineering reference, not tax advice. Have a UAE tax agent sign off every row marked Medium or Low before go-live.

## How far to trust this file

**I could not open any UAE web page.** The research environment blocks every non-package host (mof.gov.ae, tax.gov.ae, kpmg.com were all refused). Everything except the PINT AE field rules was read through search-engine extracts of the linked pages, not the pages themselves.

| Label | Meaning |
|---|---|
| **High** | I opened the official artefact. Applies only to the PINT AE rules (OpenPeppol schematron v1.0.5, unpacked from Maven Central). |
| **Med-O** | An official document (MoF, FTA, u.ae, emirate law portal) is the source, but I saw only search extracts of it. |
| **Medium** | Reputable secondary source (Big 4, law firm, major press), extract only. |
| **Low** | Conflicting, old, or single weak source. |
| **†** | From general knowledge of the law; no source seen in this research. Verify. |

Re-open the linked PDFs once these hosts are allowed: `mof.gov.ae`, `tax.gov.ae`, `docs.peppol.eu`, `dlp.dubai.gov.ae`, `dubaidet.gov.ae`, `dct.gov.ae`, `rak.ae`, `portal.shjmun.gov.ae`, `assets.difc.com`, `rulebook.centralbank.ae`, `uaelegislation.gov.ae`.

---

## 1. VAT

### 1.1 Core rules

| Rule | Detail | Effective | Conf. | Software must |
|---|---|---|---|---|
| Rate | 5% standard; restaurant food and drink is standard-rated | 2018 | Med-O | Date-effective tax-rate table; never hard-code 5 |
| Registration | Mandatory above AED 375,000 over 12 months (or expected in next 30 days); voluntary above AED 187,500; apply within 30 days. [FTA](https://tax.gov.ae/en/taxes/Vat/vat.topics/registration.for.vat.aspx) | in force | Med-O | Tenant flag `vat_registered`; if false, no VAT line and no "Tax Invoice" title; alert as rolling 12-month sales near 375k |
| Price display | Advertised prices, menus included, must include VAT (Decree-Law Art. 38). Exceptions: exports and VAT-registered buyers, labelled as VAT-exclusive (Exec. Reg. Art. 27). [WAM](https://www.wam.ae/en/article/hszr6ptm-fta-businesses-must-display-vat-inclusive-prices), [VATP020](https://solvefortax.com/legislation/190) | in force | Med-O | Store gross price; back out VAT = gross x 5/105; QR and printed menus show VAT-inclusive prices |
| Invoice deadline | Within 14 days of date of supply (Decree-Law Art. 67). [MoF text](https://mof.gov.ae/wp-content/uploads/2025/12/Federal-Decree-Law-No.-8-of-2017-and-amendments-en-3.12.25.pdf) | in force | Med-O | Issue at bill close; for late "I need a company invoice" requests, track the deadline |
| Rounding | To the nearest fils (2 decimals), mathematical (Exec. Reg. Art. 61) | in force | Med-O | Decimal maths, half-up; compute VAT per line, sum lines, keep a rounding field |
| 2026 law change | Decree-Law 16/2025: 5-year limit to claim or refund excess input VAT; no self-invoice for reverse charge. [PwC](https://www.pwc.com/m1/en/services/tax/me-tax-legal-news/2025/uae-significant-legislative-updates-tax-procedures-vat-excise-tax-laws.html) | 2026-01-01 | Medium | Age VAT credit balances; warn before 5 years |
| Exec. Reg. change | Cabinet Decision 149/2026: credit note must itself show "Tax Credit Note"; inseparable composite supplies taxed as one; input VAT blocked on large cash purchases. [KPMG](https://kpmg.com/ae/en/insights/tax-insights/Cabinet-Decision-149-of-2026-aending-certain-provisions-of-the-vat-executive-regulation.html), [EY](https://taxnews.ey.com/news/2026-1988-uae-amends-vat-executive-regulations) | 2026-10-01 | Medium | Update credit-note template |
| **Cash purchases (new today)** | Ministerial Decision 256/2026: no input VAT recovery where cash consideration exceeds **AED 100,000 per supply** or **AED 1,000,000 across all supplies in 12 consecutive months**. Unclear whether all VAT or only the excess is lost. [MoF PDF](https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-256-of-2026-On-the-Financial-Threshold-and-Controls-Relating-to-Disallowance-of-Input-Tax-Recovery-Where-the-Consideration-is-Paid-or-Intended-to-be-Paid-in-Cash-en.pdf), [A&M](https://www.alvarezandmarsal.com/thought-leadership/middle-east-tax-alert-uae-ministerial-decision-no-256-of-2026-cash-payments-and-input-tax-recovery) | **2027-01-01** | Med-O | Payment method on every supplier bill; running 12-month cash total; flag breaches as non-recoverable pending review |

### 1.2 Tax invoice: which type and which fields

Exec. Reg. Art. 59 ([FTA consolidated 09-2026](https://tax.gov.ae/datafolder/Files/Legislation/2026/Law-No-8-of-2017-and-its-amendments--09-2026.pdf), [MoF consolidated 10-2026](https://mof.gov.ae/wp-content/uploads/2026/10/Cabinet-Decision-No.-52-of-2017-of-the-Executive-Regulation-of-Federal-Decree-Law-No-8-of-2017-and-its-amendments_En.pdf)). Conf. Med-O.

**Simplified invoice allowed** when the buyer is not VAT-registered, **or** is registered and consideration is **AED 10,000 or less**. Not allowed for reverse-charge supplies. **Not available where the document must be, or voluntarily is, an e-invoice** (Art. 59(16), added by Cabinet Decision 100/2025; the MoF text disapplies clauses 2, 3, 5, 7, 8 and 15).

| Field | Simplified | Full |
|---|---|---|
| Words "Tax Invoice" | yes | yes |
| Seller name, address, TRN | yes | yes |
| Issue date | yes | yes |
| Description of goods/services | yes | yes |
| Total consideration and tax amount in AED | yes | yes |
| Buyer name, address, and TRN if registered | no | yes |
| Sequential or unique invoice number | not required; print anyway | yes |
| Date of supply if different from issue date † | no | yes |
| Per line: unit price, quantity, tax rate, amount payable in AED † | no | yes |
| Discount † | no | yes |
| Gross payable in AED, and FX rate if billed in another currency † | no | yes |

**Tax credit note** (Art. 60(1)), Med-O: words "Tax Credit Note"; seller name/address/TRN; buyer name/address/TRN if registered; issue date; original value, corrected value, difference, and tax on the difference in AED; brief reason; reference identifying the original supply. [Solve for Tax](https://solvefortax.com/legislation/131)

Software must: never edit or delete a closed bill; refund or void after close creates a linked credit note; second credit note uses the already-adjusted value; gapless sequence per branch/register.

**Consumer-law receipt rule** (separate from VAT). Cabinet Resolution 66/2023 requires a dated invoice with supplier name, address, contacts, trade licence number, tax number, item, quantity and price in AED, **in Arabic at minimum** (other languages may be added). An AED 100,000 fine is listed for no invoice or no Arabic. [MoET PDF](https://www.moet.gov.ae/documents/20121/0/CabinetDecision_66_2023_pdf.pdf/01f05bd9-a15b-b353-b297-f834152e1c3a?t=1715053584650), [Clyde & Co](https://www.clydeco.com/en/insights/2023/10/changes-to-the-uae-consumer-protection-law-what-yo). Conf. Medium. Software must: bilingual Arabic/English receipts and menu names; Arabic item name mandatory before publishing.

### 1.3 VAT treatment of F&B edge cases

| Case | Treatment | Conf. | Software must |
|---|---|---|---|
| Service charge (mandatory) | Further consideration, same VAT as the meal. FTA Taxable Person Guide s.5.5. [text](https://solvefortax.com/legislation/356) | Med-O | VAT on service charge, always |
| Voluntary tip | Freely given: outside the scope of VAT (same guide). Auto-added "gratuity" = service charge | Med-O | Separate tip ledger, no VAT, excluded from revenue and fee base; customer must opt in |
| Delivery fee charged by the restaurant | Taxable 5% | Medium | Taxable charge line |
| Aggregator orders (Talabat etc.) | Majority view: restaurant is supplier and declares VAT on full menu value, not net payout; platform charges VAT on commission. One source says the platform is the supplier. [paci](https://paci.ae/blogs/vat-return-filing-for-restaurants-uae/) vs [taxnews](https://taxnews.ae/vat-for-e-commerce-and-digital-services/) | Low | Record gross sale, commission, commission VAT, payout; per-channel `supplier_of_record` setting |
| Advance deposit for a booking | VAT due when payment is received, if it is part-payment for a supply † | Low | Tax invoice at receipt; deduct at final bill without taxing twice |
| Cancellation / no-show fee under booking terms | FTA VATP001: hotel cancellation charges **are** subject to VAT; pure damages/penalties are not. Restaurants not named. [VATP001](https://solvefortax.com/legislation/149) | Medium | Default 5% VAT on no-show and cancellation fees; configurable |
| Gift voucher | Sale is not a supply unless sold above face value (Decree-Law Art. 7); face value must be identifiable at issue (Exec. Reg. Art. 28). Some advisers apply an EU-style single-purpose rule (VAT at sale); not found in UAE law. [MoF law](https://mof.gov.ae/wp-content/uploads/2025/12/Federal-Decree-Law-No.-8-of-2017-and-amendments-en-3.12.25.pdf) | Medium | Sell voucher as liability, no VAT; VAT at redemption; VAT on any excess over face value |
| Free goods / samples / gifts | Not a deemed supply up to **AED 500 per recipient per 12 months**; output tax payable only above **AED 2,000 per supplier per 12 months**. [Exec. Reg.](https://solvefortax.com/uae-vat/deemed-supply) | Med-O | Comp reason codes; track cost and VAT by recipient (if known) and in total |
| Staff meals | Input VAT on free staff benefits is generally blocked unless legally or contractually required (VATP005; loosened by Cabinet Decision 149/2026 for documented policies). Meals made from stock: not settled. [VATP005](https://solvefortax.com/legislation/153) | Low | Separate `staff_meal` stock reason at cost; monthly report for the accountant; no automatic VAT posting |

### 1.4 VAT 201 return

| Box | Content |
|---|---|
| 1a-1g | Standard-rated supplies by emirate: Abu Dhabi, Dubai, Sharjah, Ajman, Umm Al Quwain, Ras Al Khaimah, Fujairah (letter order †) |
| 2 | Tourist refunds |
| 3 | Reverse-charge supplies |
| 4 / 5 | Zero-rated / exempt |
| 6 / 7 † | Imports / adjustments to imports |
| 8 † | Totals |
| 9 | Standard-rated expenses (net, VAT, adjustment) |
| 10 | Reverse-charge input VAT |
| 11-14 † | Totals, output tax due, recoverable tax, net payable |

Conf. Medium ([Zoho](https://www.zoho.com/ae/books/vat/guides/vat-returns-uae.html), [Tally](https://tallysolutions.com/mena/uae-vat/checklist-vat-return-filing)). Emirate = the branch making the supply. Businesses with e-commerce supplies above AED 100m in calendar 2022 instead report e-commerce (may include online delivery orders) by the customer's emirate since 2023-07-01 ([VATP033](https://solvefortax.com/legislation/200), [Grant Thornton](https://www.grantthornton.ae/globalassets/1.-member-firms/uae/pdfs/uae-vat-reporting-rules-for-electronic-supplies.pdf)). Filing and payment due 28 days after period end †.

Software must: stamp `branch_emirate` and `delivery_emirate` on every sale; produce a VAT 201 worksheet with drill-down to bills.

### 1.4a One business, several registrations

Read only in secondary sources, on 2 January 2027; the official law sites could not be reached. Confidence: Low to Med. Check Decree-Law 8/2017 before relying on any of it.

- A **tax group** is two or more persons registered as one taxable person. Supplies between its members are disregarded ([PwC summary](https://taxsummaries.pwc.com/united-arab-emirates/corporate/group-taxation)).
- Two companies **not** in a tax group are separate taxable persons, so goods one passes to the other are taken to be a supply between them, even under one owner.
- Between **related parties** the value is said to be the market value where the price is lower and the receiver cannot recover all the input tax. A restaurant usually recovers all of it, so the transfer value may stand.

In the product: both the tax group and VAT on stock sent between the companies are **questions to the business**, never a default. The value used is the cost of the goods.

### 1.5 Retention and penalties

| Rule | Detail | Effective | Conf. |
|---|---|---|---|
| Tax records | 5 years generally, 7 for real estate; **+2 years** while a refund claim is undecided (Cabinet Decision 17/2026). [MoF](https://mof.gov.ae/en/news/ministry-of-finance-announces-amendments-to-tax-procedures-executive-regulations-effective-april-2026/) | 2026-04-01 | Med-O |
| Corporate tax records | 7 years from end of tax period (Decree-Law 47/2022 Art. 56) | in force | Medium |
| Electronic records | FTA Decision 4/2026: complete, identical to original, legible, accessible on request, including access to the system itself, passwords and encryption keys; partial scans not accepted. [text](https://solvefortax.com/legislation/290) | 2026-07-30 | Medium |
| VAT penalties | Cabinet Decision 129/2025, amending 40/2017. [MoF PDF](https://mof.gov.ae/wp-content/uploads/2025/11/Cabinet-Decision-No.-40-of-2017-and-its-amendments-v14.11.25.pdf), [PwC](https://www.pwc.com/m1/en/services/tax/middle-east-tax-news-alerts/2025/use-revised-administrative-penalty-framework-for-violation-of-tax-laws.html) | 2026-04-14 | Med-O |

Penalty amounts: no tax invoice or credit note in time AED 2,500 per case; prices not shown VAT-inclusive AED 5,000; records AED 10,000, then 20,000 if repeated within 24 months; late return AED 1,000, then 2,000 within 24 months; incorrect return AED 500, then 2,000; late payment 14% a year; voluntary disclosure 1% a month on the difference, plus a fixed 15% if the FTA notified an audit first.

Software must: keep all financial data at least 7 years with a legal-hold flag; full export on tenant exit; read-only auditor role.

---

## 2. E-invoicing (Peppol PINT AE, 5-corner)

### 2.1 Timeline (current; checked through 21 December 2026 announcements)

| Group | Appoint ASP by | Live by |
|---|---|---|
| Voluntary / pilot | - | from 2026-07-01 |
| Revenue **AED 50,000,000 or more** | **2026-10-30** (moved from 31 July 2026 by Ministerial Decision 66/2026) | **2027-01-01 (today)** |
| Revenue below AED 50m | 2027-03-31 | **2027-07-01** |
| Government entities | 2027-03-31 | 2027-10-01 |

Conf. Med-O. Sources: [MD 244/2025](https://mof.gov.ae/wp-content/uploads/2025/09/Ministerial-Decision-No.-244-of-2025-on-the-Implementation-of-the-Electronic-Invoicing-System.pdf), [Deloitte on the extension](https://www.deloitte.com/middle-east/en/services/tax/perspectives/uae-e-invoicing-asp-appointment-deadline-extended-but-go-live-remains-01012027.html), [KPMG July 2026](https://kpmg.com/us/en/taxnewsflash/news/2026/07/tnf-uae-phased-implementation-of-e-invoicing-beginning-january-1-2027.html). No postponement of the 1 January 2027 date was found.

### 2.2 What changed in H2 2026

| Instrument | Change |
|---|---|
| [MD 197/2026](https://mof.gov.ae/wp-content/uploads/2026/10/Ministerial-Decision-No.-197-of-2026-%E2%80%93-Amending-Certain-Provisions-of-Ministerial-Decision-No.-243-of-2025-on-the-Electronic-Invoicing-System_En.pdf) (from 2026-10-01) | Issue and transmit within **14 business days** of the transaction; in-UAE data storage rule removed; 2-business-day system-failure notice repealed; supplies inside a VAT group excluded for 24 months from 2027-01-01 |
| [MD 168/2026](https://mof.gov.ae/wp-content/uploads/2026/10/Ministerial-Decision-No-168-of-2026-on-Eligibility-criteria-and-Accreditation-Procedure-EN-FINAL.pdf) | New ASP accreditation rules: only fully accredited ASPs may operate. About 90 listed in December 2026 ([MoF list](https://mof.gov.ae/en/about-us/initiatives/einvoicing/pre-approved-einvoicing-service-providers/)) |
| [Cabinet Decision 173/2026](https://solvefortax.com/legislation/295) | Replaces penalty Decision 106/2025 (amounts in 2.5) |
| [Guidelines V2.1, 2026-11-25](https://solvefortax.com/legislation/300) | Technical update; no date or scope change |
| [MD 269/2026](https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-269-of-2026-amending-MD-No.-243-of-2025-En.pdf) (announced 2026-12-21) | Excludes individuals who are not VAT taxable persons, board-member duties, and certain imports up to AED 1,000 |
| PINT AE **1.0.5** | Validation rules valid from 2026-11-17 |

### 2.3 Scope for restaurants

- **B2C is out** until the Minister decides otherwise. A business selling **only** B2C is outside the system entirely (MD 243/2025 as amended, [consolidated Dec 2026](https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-243-of-2025-and-its-amendments-%E2%80%93-Consolidated-version-En.pdf)). Med-O. Walk-in diners keep the simplified tax invoice.
- **B2B and B2G are in**, whether or not the buyer or seller is VAT-registered: catering, corporate events, monthly corporate accounts, staff-meal contracts, and a diner who wants the bill in a company name. The AED 10,000 simplified-invoice shortcut does **not** apply to e-invoices. Med-O.
- **TRN not captured at the till**: one vendor guide says the sale is generally treated as B2C ([Tally](https://tallysolutions.com/mena/uae-vat/uae-e-invoicing-retail-pos-compliance/)). Low. No MoF text found on restaurants, petty cash, or employees paying for employers.
- **Buying side**: an in-scope restaurant also receives supplier e-invoices. Input VAT recovery requires keeping the e-invoice where one was required (Decree-Law Art. 55(1)(c)). Med-O.

### 2.4 What the POS/ERP vendor must build

The platform does **not** need to be an ASP; it needs an API connection to an accredited one.

1. Flow: platform builds the invoice data -> seller's ASP validates and converts to PINT AE -> buyer's ASP delivers -> ASPs report tax data to the FTA.
2. `EInvoiceProvider` adapter interface (submit, status, receive, cancel via credit note), one ASP account per legal entity.
3. Bill-close question: "Personal or company invoice?" Company captures TRN/TIN, legal name, address, emirate.
4. Queue with status (pending, accepted, rejected, delivered), retry, and a 14-business-day countdown.
5. Inbox: turn received supplier e-invoices into purchase bills. This also feeds ingredient costs automatically.
6. Readiness check on tenant setup: revenue band, go-live date, ASP appointed, trade licence data complete.

### 2.5 E-invoicing penalties (Cabinet Decision 173/2026), Medium

| Violation | Penalty |
|---|---|
| Not implementing the system or not appointing an ASP | AED 5,000 + AED 5,000 per month or part, max AED 50,000 in any 12 months |
| E-invoice not issued and transmitted in time | AED 100 each, max AED 5,000 per month |
| E-credit note not issued and transmitted in time | AED 100 each, max AED 5,000 per month |
| Not telling the ASP about changed registration data | AED 250 per day, max AED 5,000 per month |

Voluntary users are not penalised. In force the day after gazette publication (date not seen).

### 2.6 PINT AE 1.0.5 encoding rules (High: read from the schematron)

Source: OpenPeppol PINT AE billing rules 2026.11, in [`com.helger.phive.rules:phive-rules-peppol-pint:5.1.4`](https://repo1.maven.org/maven2/com/helger/phive/rules/phive-rules-peppol-pint/5.1.4/). That library can validate documents in our own tests. Spec: [docs.peppol.eu](https://docs.peppol.eu/poac/ae/pint-ae/bis/). MoF lists **51 mandatory fields** for a tax invoice: [V1.1, 28 Oct 2026](https://mof.gov.ae/wp-content/uploads/2026/10/UAE-Electronic-Invoice-Mandatory-Field-Requirements.pdf) (Med-O).

**Header**

| Field | Rule |
|---|---|
| CustomizationID | starts `urn:peppol:pint:billing-1@ae-1` (self-billing: `urn:peppol:pint:selfbilling-1@ae-1`) |
| ProfileID | starts `urn:peppol:bis:billing` (or `urn:peppol:bis:selfbilling`) |
| ID, IssueDate | invoice number; date `YYYY-MM-DD` |
| UUID (BTAE-07) | always required |
| InvoiceTypeCode | `380` tax invoice, `480` out of scope of VAT. Credit notes: `381`, `81`. Self-billing: `389` invoice, `261` credit note |
| ProfileExecutionID (BTAE-02) | exactly 8 characters of 0/1. Positions: 1 free zone, 2 deemed supply, 3 margin scheme, 4 summary invoice, 5 continuous supply, 6 disclosed agent, 7 e-commerce, 8 export. Normal restaurant sale `00000000`. Monthly corporate account `00010000` needs InvoicePeriod. E-commerce needs delivery line 1, city, emirate |
| DocumentCurrencyCode | AED; if not AED, TaxCurrencyCode=AED, FX rate (max 6 decimals), VAT and total in AED also required |
| DueDate | required if amount due > 0 (not on credit notes or deemed supply) |
| PaymentMeansCode | required except credit notes and deemed supply; UNCL4461; account ID if credit transfer |

**Parties**

| Field | Rule |
|---|---|
| Endpoint | scheme `0235`, value = 10-digit TIN matching `^1[0-9]{9}$` (first 10 digits of TRN) |
| Seller VAT ID (TRN) | 15 digits, starts `1`, ends `03`; required except types 480/81 |
| Legal registration ID | required, with type `TL` (trade licence), `EID`, `PAS` or `CD`; `TL` also needs issuing authority name |
| Name, address line 1, city, country, emirate | required for seller and buyer. Emirate codes: `AUH DXB SHJ AJM UAQ RAK FUJ` |
| Predefined buyer endpoints (Medium) | `9900000097` deemed supply; `9900000098` buyer not on UAE e-invoicing; `9900000099` export, buyer not on Peppol. [Spec s.1.5.3](https://docs.peppol.eu/poac/ae/pint-ae-sb/bis/) |

**Lines and totals**

| Field | Rule |
|---|---|
| Line | ID, quantity, unit code (UN/ECE Rec 20), net amount, item name **and** description, net price, gross price, base quantity |
| Line AED amounts | line amount in AED (BTAE-10) always; line VAT in AED (BTAE-08) unless exempt |
| Tax category | `S` (must be 5.00), `Z`, `E` (reason code needed), `O`, `AE` reverse charge, `N` margin scheme |
| Item type | `G` goods or `B` both require an HS code (listID `HS`); service code uses `SAC` |
| Service charge / municipality fee | document-level charge: amount, VAT category, reason or reason code; base and % together or neither |
| Line arithmetic | net = qty x price / base qty + charges - allowances, tolerance 0.02 |
| VAT breakdown | VAT = round(taxable x rate, 2), tolerance 0.02 |
| Totals | excl. VAT = lines - allowances + charges; incl. = excl. + VAT; due = incl. - paid + rounding. Exact, 2 decimals |
| Credit note reason | one of `DL8.61.1.A` to `DL8.61.1.E`, or `VD`. Original invoice reference required unless `VD`, and forbidden if `VD` |

Open question: is a catering meal a service or goods? Goods need an HS code on every menu item. Keep an optional `hs_code` and an `item_type` per menu item.

---

## 3. Municipality and tourism fees on F&B

### 3.1 Fee matrix

| Location | Ordinary standalone restaurant/cafe | Restaurant inside a hotel | Bar, nightclub, alcohol-licensed restaurant outside a hotel | Conf. |
|---|---|---|---|---|
| **Dubai (mainland)** | 0% | **7%** municipality fee | **7%** if licensed to sell alcohol (per Dubai Municipality official quoted in press) | Rate Med-O; scope Medium |
| **DIFC** | 0% | **7%** Authority Fee to DIFCA | **7%**: definition includes a restaurant or bar licensed to sell alcohol | Med-O |
| **Abu Dhabi** | 0% | **0%** since 2023-09-01 (was 6% + 4%) | not found | Medium |
| **Ras Al Khaimah** | 0% | **7%** Destination Fee | **7%** if licensed to serve alcohol, club restaurants included | Med-O |
| **Sharjah** | 0% | **10%** municipality fee, including separately licensed restaurants in the hotel | n/a (alcohol prohibited) | Med-O (text dates from 2014) |
| **Ajman** | unclear | fee exists, rate **not verified** (10% in old reports) | not verified | Low |
| **Fujairah** | unclear | 10% shown on one hotel's rate page | not verified | Low |
| **Umm Al Quwain** | not found | not found | not found | Low |

"0%" for ordinary standalone outlets means the laws found do not cover them, not that an exemption was seen.

### 3.2 Details by emirate

- **Dubai.** Decree 27/2019 cut the fee on hotel establishment sales (Regulation 2/2006) from 10% to 7% ([text](https://dlp.dubai.gov.ae/Legislation%20Reference/2019/Decree%20No.%20(27)%20of%202019%20Concerning%20Reduction%20of%20and%20Exemption%20from%20Fees%20and%20Fines%20in%20the%20Emirate%20of%20Dubai.html)). Scope: "hotels, hotel apartments and restaurants that are allowed to sell alcohol" ([Gulf News](https://gulfnews.com/business/tourism/july-1-deadline-for-dubai-hotels-to-cut-municipality-fee-1.2238010)).
- **Dubai 2026 relief.** Fees were deferred from 1 April 2026, then a 21 May 2026 package gave "exemption from collection of the Tourism Dirham and the sales fees on hotel rooms and restaurants" for DET-registered establishments ([Media Office](https://www.mediaoffice.ae/en/news/2026/may/21-05/hamdan-bin-mohammed)). One consultancy, citing Executive Council Resolution 40/2026, lists the relief as ended (Tourism Dirham to 30 Sep 2026; nightclubs and beachfront hotels excluded from the extension) ([TRW](https://uae.trw.co/dubai-incentive-package-2026/)). **No official end notice found**, and a Q4 2026 update says no end date had been published as of 5 October 2026 ([Naiteshift](https://naiteshift.com/blog/uae-holiday-home-regulation-update/)). **Status on 2027-01-01 is UNKNOWN.** Do not assume 7% or 0%: ask at setup and confirm with DET.
- **DIFC.** Payable from 2025-01-01; shown on the guest invoice with any service charge; monthly sales statement; payers are exempt from the Dubai Municipality fee ([Operating Regulations](https://assets.difc.com/v1/media/edge/images/dubaiintern0078-difcexperie96c5-production-3253/media/project/difcexperiences/difc/difcwebsite/documents/difc_docs/operating-regulations_2018_revised-2025-old.pdf)). A Version 4 dated 2026-10-15 exists; not checked for changes.
- **Abu Dhabi.** DCT removed the 6% tourism and 4% municipality fees on hotel restaurants. Hotel bills still carry 4% tourism + 4% municipality ([Abu Dhabi Media Office](https://www.mediaoffice.abudhabi/en/tourism/department-of-culture-and-tourism-abu-dhabi-revises-hotel-fees-to-foster-investment-in-hospitality-sector/), [WAM](https://www.wam.ae/en/details/1395303185946)). Visit Abu Dhabi still mentions a 6% levy at restaurants; probably stale.
- **Ras Al Khaimah.** Law 3/2021, from 2021-05-01: 7% of hotel establishment sales including food and drinks; covers separately licensed restaurants and nightclubs inside hotels, and alcohol-licensed restaurants; added to the customer's bill; arises when the invoice is issued; remit with a monthly sales statement **by the 14th of the next month** ([RAK law portal](https://www.rak.ae/wps/portal/rak/legislative-committee/legislation-search/)).
- **Sharjah.** 10% of monthly room, F&B and other revenue; due **before the 16th of the next month**; fee and service charge must be itemised on the invoice, otherwise the fee is computed on the full amount paid; free F&B becomes chargeable above thresholds (6% of annual F&B sales for 4-star and above) ([guidelines PDF](https://portal.shjmun.gov.ae/en/Education/Documents/Guidelines%20of%20the%20regulations%20eng%20.pdf)).
- **Ajman.** Tourism-fee payments were deferred for six months from 2026-03-01, which confirms a fee exists; Skift says restaurants are included ([Skift](https://skift.com/2026/04/28/bahrain-gives-travel-a-grace-period-on-fees/)).

### 3.3 Calculation order: UNRESOLVED, must be configurable

No official source states whether the fee is charged on the service charge, or whether VAT is charged on the fee.

- **For VAT on the fee:** the GCC VAT Agreement says taxable value includes fees due as a result of the supply and all taxes except VAT ([text](https://solvefortax.com/legislation/123)); UAE law defines consideration as all that is received.
- **Against:** most UAE advisory blogs treat the fee as a government levy outside VAT ([paci](https://paci.ae/blogs/uae-hospitality-tourism-vat/)). One says no official order is published anywhere.

```
N   = net items after discounts, excluding VAT, service charge and fee
SC  = round(N * sc_rate, 2)
FEE = round((N + (fee_on_sc ? SC : 0)) * fee_rate, 2)
VAT = round((N + SC + (vat_on_fee ? FEE : 0)) * vat_rate, 2)
TOTAL = N + SC + FEE + VAT        (tips added after, no VAT, no fee)
```

| N=100, SC 10%, VAT 5% | fee 7%: FEE / VAT / TOTAL | fee 10%: FEE / VAT / TOTAL |
|---|---|---|
| fee on N, VAT excludes fee | 7.00 / 5.50 / **122.50** | 10.00 / 5.50 / 125.50 |
| fee on N, VAT includes fee | 7.00 / 5.85 / **122.85** | 10.00 / 6.00 / 126.00 |
| fee on N+SC, VAT excludes fee | 7.70 / 5.50 / **123.20** | 11.00 / 5.50 / 126.50 |
| fee on N+SC, VAT includes fee | 7.70 / 5.89 / **123.59** | 11.00 / 6.05 / 127.05 |

For all-inclusive menu prices, divide the gross by the combination's factor (1.225, 1.2285, 1.232, 1.23585 at 7%) to get N, then put any fils difference in the rounding field. Standalone outlet: N = gross / 1.05.

Recommendation: force a choice at setup for any outlet with a fee. Suggested starting value: fee on N, VAT includes fee. It follows the only official wording found and avoids under-declaring VAT. This is my judgement, not a rule.

### 3.4 Service charge

| Point | Detail | Conf. |
|---|---|---|
| Standalone outlets, Dubai | DED official: illegal unless the restaurant is part of a hotel; DIFC and similar zones are separate ([Gulf News](https://gulfnews.com/uae/government/10-service-fee-in-some-dubai-restaurants-legal-1.1704402), [Khaleej Times](https://www.khaleejtimes.com/article/fast-food-chains-come-under-service-charge-ban)). Reports are old; some 2024-26 guides say it is allowed. No current official text found | Low |
| Hotel outlets | 10% is normal practice; one source calls it a cap | Medium |
| Who keeps it | The establishment; it is not a government tax | Medium |

Software must: service charge off by default; enabling it on a non-hotel, non-free-zone outlet shows a legal warning and needs owner confirmation; rate shown on menu, QR checkout and bill; never label it a tax.

**Required fee engine:** date-effective rules keyed by emirate, zone, outlet type (standalone, in-hotel, hotel-operated, club) and `alcohol_licensed`, each with rate, base flags, authority name, filing day and holiday periods; monthly statement export per authority.

---

## 4. Alcohol

| Rule | Detail | Conf. | Software must |
|---|---|---|---|
| Dubai 30% fee | In force again since **2025-01-01** after suspension in 2023-24. Under Decree 1/2016 Art. 4 it is charged to **importers/distributors on their monthly sales**, so venues pay it inside the purchase price. [Bird & Bird](https://www.twobirds.com/en/insights/2025/reinstatement-of-alcohol-sales-tax-in-dubai-in-2025). No 2026 change found | Medium | Include in landed cost; **no 30% line on customer bills** |
| Abu Dhabi | Sources conflict (20%, 30%, or none); no official text | Low | Same: cost only |
| Excise | Alcohol is not in the excise goods list (tobacco, e-smoking, energy, carbonated, sweetened drinks) | Medium | No excise field for alcohol |
| Minimum age | **21** in Dubai and Abu Dhabi and as the general threshold | Medium | Per-emirate setting, default 21 |
| Ras Al Khaimah | **18** since 2026-01-01, RAKTDA Circular 1/2026, trade press only. [Hotelier ME](https://www.hoteliermiddleeast.com/news/ras-al-khaimah-cuts-legal-drinking-age-to-18) | Medium | RAK = 18, tenant may keep 21 |
| Sharjah | Alcohol prohibited | Medium | Block alcohol items for Sharjah outlets |
| Sale without licence | Venue needs an emirate licence (DET, DCT, RAKTDA); heavy fines reported (AED 500,000 minimum, Legal 500) | Medium | Alcohol items only if the outlet has a licence number and unexpired date; expiry alerts |

Software must also: `contains_alcohol` flag on items and modifiers (recipes too); staff age-check prompt on first alcohol item; no alcohol in delivery or QR self-order unless the owner enables it with staff confirmation; time-of-day rules for happy hour and Ramadan. I found no official text on ID logging, serving hours or menu labelling.

---

## 5. Excise tax

| Rule | Detail | Effective | Conf. |
|---|---|---|---|
| Sweetened drinks, per litre | 8 g+ sugar/100 ml: **AED 1.09**; 5 to under 8 g: **AED 0.79**; under 5 g or artificial sweetener only: **AED 0** | 2026-01-01 | Med-O |
| Energy drinks, tobacco, e-smoking | 100% | in force | Medium |
| Carbonated drinks with added sugar | Taxed under the per-litre model, no longer 50% | 2026-01-01 | Medium |
| **Drinks prepared in restaurants** | **Excluded** when prepared in restaurants or similar and served in an open, unsealed container for direct consumption (Cabinet Decision 197/2025 Art. 7(5)(f)) | 2026-01-01 | Med-O |

Sources: [Cabinet Decision 197/2025](https://mof.gov.ae/wp-content/uploads/2025/12/Cabinet-Decision-No.197-of-2025-on-Excise-Goods-Excise-Tax-Rates-and-the-Methods-of-Calculating-the-Excise-en-11.12.25.pdf), [FTA page](https://tax.gov.ae/en/taxes/excise.tax/excise.tax.topics/calculating.excise.tax.according.aspx), [Deloitte](https://www.deloitte.com/middle-east/en/services/tax/perspectives/uae-fta-public-clarifications-on-the-new-excise-tax-mechanism-for-sweetened-drinks.html).

Software must: no excise on the bill; excise on bought-in cans is part of cost. Warn if an item is a sweetened house drink sold **sealed** (bottled iced tea, cold brew): the exclusion would not apply and producer registration may be needed.

---

## 6. Corporate tax (ERP relevance)

| Rule | Detail | Conf. |
|---|---|---|
| Rate | 0% up to AED 375,000 taxable income, 9% above | Med-O |
| **Small Business Relief** | Revenue AED 3,000,000 or less in the current and all earlier periods. **Extended**: tax periods ending on or before **31 December 2029** (MD 131/2026; previously end of 2026). Not for Qualifying Free Zone Persons. [DLA Piper](https://www.dlapiper.com/en/insights/publications/gulf-tax-insights/2026/gulf-tax-insights-august-2026/uae-extends-corporate-tax-relief-for-small-businesses) | Medium |
| Filing | Return and payment within 9 months of period end; still required under relief | Med-O |
| Free zone | 0% only on Qualifying Income; 9% from the first dirham on the rest. Assume restaurant sales to individuals do not qualify; the FTA guide extract was cut off | Medium |
| Audit | Audited accounts above AED 50m revenue, or if QFZP, or any tax group ([MD 84/2025](https://mof.gov.ae/wp-content/uploads/2025/04/Ministerial-Decision-No.-84-of-2025-on-Audited-Financial-Statements.pdf)) | Med-O |
| Accounting basis | Cash basis allowed up to AED 3m revenue; otherwise accrual. IFRS for SMEs up to AED 50m | Medium |
| Records | 7 years | Medium |

Software must: accrual ledger by default; AED 3m and AED 50m revenue alerts; estimated corporate tax line, clearly marked as an estimate.

---

## 7. Payments

### 7.1 Regulation

| Rule | Detail | Conf. | Software must |
|---|---|---|---|
| Technical provider exclusion | CBUAE Retail Payment Services Regulation excludes technical providers that **never possess the funds**, including terminals and data processing. Payment initiation and account information are **not** excluded. [Rulebook](https://rulebook.centralbank.ae/en/rulebook/exclusions-0) | Med-O | Restaurant is merchant of record with its own gateway account; money settles directly to it |
| New Central Bank law | Decree-Law 6/2025 (in force 2025-09-16) Art. 62 reaches anyone who "facilitates" a licensed activity. CBUAE FAQ: pure software/technology providers fall outside unless they themselves carry on or facilitate a financial activity; the FAQ is not binding. Transition ended 2026-09-16. Fines AED 50,000 to AED 500m for unlicensed activity. [Pinsent Masons](https://www.pinsentmasons.com/out-law/news/cbuae-guidance-technology-firms-regulation-shift), [Art. 62](https://rulebook.centralbank.ae/en/rulebook/article-62-carrying-licensed-financial-activities-through-emerging-technologies) | Med-O | No pooled account, no wallet balances, no split payouts, no own-brand "payment service" wording. Get written legal advice before launch |
| Stored value | Gift cards or house accounts usable across unrelated merchants may be a licensed activity (my inference) | Low | Restrict to the issuing tenant |
| Card surcharge | Extra fees on credit cards prohibited (2011 resolution; Cabinet Resolution 66/2023 Art. 5(3)); fines up to AED 100,000 reported; debit cards less clear. [Gulf News](https://gulfnews.com/uae/uae-charging-fee-on-card-payments-not-allowed-1.1329636) | Medium | No card-surcharge feature |
| Aani | Domestic instant payments; static and dynamic merchant QR, through a bank or gateway. No public merchant API or fee schedule found | Medium | Aani as a payment method via gateway; do not build direct |
| Jaywan | National card scheme. Online acceptance live at Network International (2026-07-20), Checkout.com, Telr. An acceptance mandate is mentioned by Checkout.com only | Medium | Tender type `jaywan`; prefer gateways that support it |

### 7.2 Gateways

| Provider | Public docs / test mode | In person | Notes |
|---|---|---|---|
| **Ziina** | [docs.ziina.com](https://docs.ziina.com/api-reference/payment-intent/create); `test: true` flag on payment intent | Own Tap to Pay app | Simplest API; same token for live and test |
| **Stripe UAE** | Full public docs and test mode † | Terminal and Tap to Pay reported **not available in UAE** ([source](https://ziina.com/blog/how-do-small-businesses-accept-tap-to-pay-payments-without-a-terminal)) | About 2.9% + AED 1 reported |
| **Network International N-Genius** | [Free sandbox](https://www.network.ae/en/merchant-solutions/ecommerce-payments/developers), pay-by-link, direct API | [Apple Tap to Pay SDK, UAE only](https://docs.ngenius-payments.com/docs/apple-tap-to-pay-sdk) | Only provider found with public online **and** in-person UAE docs |
| **Telr** | [docs.telr.com](https://docs.telr.com/reference/createorder) hosted page and REST orders | not found | Jaywan enabled |
| **Tap Payments** | [developers.tap.company](https://developers.tap.company/docs/payment-methods); test and live keys | not found | |
| **Checkout.com** | [Sandbox + hosted page](https://www.checkout.com/docs/payments/accept-payments/accept-a-payment-on-a-hosted-page/manage-your-hosted-payments-page) | not found | Suits larger merchants † |
| **Geidea** | [docs.geidea.net](https://docs.geidea.net/docs/geidea-checkout-v2); sandbox simulator; UAE base URL | not found | Direct API needs PCI DSS; hosted checkout does not |
| **PayTabs** | [Hosted page APIs](https://support.paytabs.com/en/support/solutions/articles/60000905805-3-2-2-hosted-payment-page-apis-apms) | not found | |
| **Magnati, Mashreq NEOPAY** | No public docs found | sales contact | Common bank terminals: start with manual "card, external terminal" tender |
| **Tabby / Tamara** | [docs.tabby.ai](https://docs.tabby.ai/introduction/faq) (test vs live by key; POS pages exist) / [docs.tamara.co](https://docs.tamara.co/docs/paytabs) | Tabby POS | Low priority for dining |

Suggested order: (1) Ziina and Stripe for QR pay-at-table, (2) N-Genius for online plus terminals, (3) Telr or Tap on demand. Use hosted checkout only, verify webhooks, and never store card data. All fees quoted above come from comparison blogs; get real quotes.

---

## 8. Configuration seed

| Key | Value | Conf. |
|---|---|---|
| `vat_rate` | 5% | Med-O |
| `simplified_invoice_max_registered_buyer` | AED 10,000 (not for e-invoices) | Med-O |
| `fee.dubai.hotel_or_alcohol_licensed` | 7% standard rate, with a dated 2026 exemption whose end is unconfirmed: ask at setup whether it is being collected today | Medium |
| `fee.difc.hotel_or_alcohol_licensed` | 7%, from 2025-01-01 | Med-O |
| `fee.abu_dhabi.hotel_restaurant` | 0%, from 2023-09-01 | Medium |
| `fee.rak.hotel_or_alcohol_licensed` | 7%, from 2021-05-01, file by 14th | Med-O |
| `fee.sharjah.hotel_restaurant` | 10%, pay before 16th | Med-O |
| `fee.ajman`, `fee.fujairah`, `fee.uaq` | no default: ask at setup | Low |
| `fee_on_sc`, `vat_on_fee` | no silent default: ask at setup | Low |
| `service_charge` | off; 10% typical in hotels | Medium |
| `einvoice.go_live` | 2027-01-01 if revenue >= AED 50m, else 2027-07-01; B2B/B2G only | Med-O |
| `einvoice.deadline` | 14 business days | Med-O |
| `min_drinking_age` | 21; RAK 18; Sharjah alcohol blocked | Medium |
| `retention_years` | 7, plus legal hold | Medium |
| `cash_purchase_limit` | AED 100,000 per supply; AED 1,000,000 per 12 months | Med-O |
| `deemed_supply` | AED 500 per recipient; AED 2,000 output tax, per 12 months | Med-O |

## 9. Not verified or in conflict

1. VAT on municipality/destination fees, and fee on service charge: no official statement found; sources split.
2. Whether Dubai's 2026 fee exemption has formally ended.
3. Dubai 7% on licensed venues outside hotels: rests on an old press quote plus one 2026 consultancy. Regulation 2/2006 text not found in English. A 2025 refund resolution defines "sales" as rooms only, for that scheme.
4. Service charge at standalone restaurants: old official statements say illegal; newer guides disagree.
5. Ajman, Fujairah and Umm Al Quwain fee rates; Abu Dhabi bars and nightclubs.
6. Sharjah text dates from 2014; current validity not confirmed.
7. Abu Dhabi alcohol levy.
8. Ras Al Khaimah drinking age 18: trade press only, official circular not seen.
9. How a restaurant should treat a diner who asks for a company invoice late, or an employee paying for an employer, under e-invoicing. Crowe (2025) also wrote that simplified invoices end even for non-registered customers, which conflicts with the B2C exclusion.
10. Whether meals are "goods" (HS code needed) or "services" in PINT AE.
11. Who is the VAT supplier on delivery-app orders.
12. VAT on staff meals made from stock, and on forfeited restaurant deposits.
13. Cash-purchase rule: whole VAT lost, or only the part above the limit.
14. Jaywan acceptance mandate terms; Aani merchant pricing and API; Magnati and NEOPAY developer access.
15. Items marked †: VAT 201 letter order and boxes 7, 8, 11-14; 28-day filing date; several full-invoice fields; VAT timing on deposits.
