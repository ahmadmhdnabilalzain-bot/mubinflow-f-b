# UAE F&B compliance (non-tax): food safety, licensing, tourism, consumer, environment, labour, privacy, alcohol/shisha

Checked: 2027-01-01. Tax (VAT, excise, corporate tax, e-invoicing, municipality/tourism fees) is out of scope here.

## 0. How to read this

**Evidence limit.** UAE government and news sites could not be opened from the research environment (network allowlist). Everything below comes from a search tool that returns **short quotes plus its own summaries** of the linked pages. No document was read in full, so context, exceptions and later amendments may be missing. Before go-live, open the linked original for every rule that will be hard-coded.

| Confidence | Meaning |
|---|---|
| High | The search tool quoted or summarised the official document itself (regulator, legislation portal, official media office). Still needs a check against the original |
| Medium | Reputable news or law-firm source; not seen in the official text |
| Low | Vendor blog, old source, or sources conflict. Make it configurable, never hard-code |

**Design rule:** every number below belongs in a versioned `compliance_rules` table keyed by emirate, zone, venue type and effective date. Several rules changed in the last 8 months.

### What is new or about to change

| Date | Change | Who |
|---|---|---|
| 1 Jun 2026 | Wages due on the 1st of the following month; 85% threshold; old 15-day grace gone | All emirates |
| 1 Oct 2026 | Healthy-menu minimums and potassium-enriched salt | Abu Dhabi, DCT tourism-licensed outlets |
| 30 Nov 2026 | Music licence fee collection postponed, no new date | All emirates |
| 1 Jan 2027 | Delivery-rider rules (Cabinet Decision 174/2026); labour-law amendments (Decree-Law 23/2026) | All emirates |
| 2027 (no official date) | "Transparent Kitchen" AI cameras reported for every restaurant | Dubai |
| 1 Jun 2027 | Calories on every menu, print and digital | Abu Dhabi |

---

## 1. Constants for the rules engine

### 1.1 Temperatures and times

| Control | Dubai | Notes for other emirates | Conf. |
|---|---|---|---|
| Chilled high-risk food | <= 5 C | Sharjah transport: -3 to 5 C ([manual][shj-manual]) | High ([Food Code][fc13]) |
| Frozen | <= -18 C | Same in Sharjah transport | High |
| Hot holding | >= 60 C, **checked hourly** ([FoodWatch][fw]) | Abu Dhabi guides use a 5-63 C danger zone, max 2 h ([ADAFSA code 22][ad22], 2012). Use **63 C** in Abu Dhabi | High (Dubai) / Medium (AD) |
| Cooking, core | >= 75 C, or validated equivalent time/temperature | 70 C for 2 min **not** found in official text | High |
| Cooling | 60 to 20 C within 2 h, then to 5 C within a further 4 h (6 h total). Record start and end | The common "21 C" figure is **not** the Dubai Code | High |
| Cooling food made at room temperature | To 5 C within 4 h | | High |
| Reheating | Core > 75 C, within 1 h, **never re-cool** | | High |
| Hot food between 5 and 60 C | Discard after 2 h | | High |
| Cold high-risk food between 5 and 60 C | Discard after 4 h | | High |
| Chilled ready-to-eat held > 6 h | Must carry an expiry time or date | | High |
| Thawing | Fridge <= 5 C or cold water; cook within 72 h | Arabic text was garbled | Low |
| Delivery transit | Hot >= 60, cold <= 5; max **30 min** unless actively temperature controlled | | High ([GU63][gu63]) |

A Dubai Municipality press release quotes 65 C for hot storage; the Code says 60 C. Probe tolerance and calibration interval: not found (only "calibrated thermometer").

### 1.2 Record retention

| Record | Minimum | Conf. | Source |
|---|---|---|---|
| Traceability (supplier, receipt date, quantity, batch) | **5 years** default; 180 days for short-life food; expiry + 180 days where shelf life > 5 years | Medium (official text, fragmentary excerpt) | [Cabinet Res. 26/2017][cr26] |
| Complaint investigation and corrective action | 1 year | High | [Dubai Food Code][fc13] |
| Food safety audit reports | 4 years | High | same |
| Temperature, cleaning, HACCP monitoring logs | **No period found** | - | keep 5 years |
| Employee file | 2 years after end of service | High | [Decree-Law 33/2021, Art. 13][dl33] |
| Alcohol accounting records (Abu Dhabi) | 5 years | High | [DCT Circular 3/2021][dct3-21] |
| SMS marketing consent evidence | 2 years, produce within 3 working days | Low (secondary) | [TDRA policy][tdra-policy] |
| CCTV | See section 2.3 | | |

**Software default:** keep all food safety and purchase records for max(5 years, expiry + 180 days).

### 1.3 Payroll formulas (onshore private sector)

```
hours       : 8/day, 48/week; max 144 h in any 3 weeks; overtime max 2 h/day
break       : >= 1 h in total after 5 consecutive hours (unpaid, not working time)
Ramadan     : normal hours - 2 h/day
overtime    : hourly(basic) x 1.25 ; x 1.50 between 22:00 and 04:00 (the 1.50 does not apply to shift workers)
rest day    : substitute day OR normal pay + 50%
public hol. : substitute day OR day's wage + 50% of basic
gratuity    : eligible at >= 1 year, last BASIC wage only
              = basic/30 x (21 x min(Y,5) + 30 x max(Y-5,0)), pro rata for part years, capped at 24 x monthly wage
part-time   : full-time gratuity x (contract annual hours / full-time annual hours)
final pay   : wages + gratuity within 14 days of contract end
annual leave: 30 days/year; 2 days/month between 6 and 12 months of service
sick leave  : after probation, 90 days/year = 15 full + 30 half + 45 unpaid
maternity   : 60 days = 45 full + 15 half (Cabinet may add more from 1 Jan 2027)
juveniles   : 15+ only; 6 h/day; no work 19:00-07:00; no overtime, rest-day or holiday work
```

Sources: [u.ae hours][uae-hours], [u.ae gratuity][uae-eos], [Decree-Law 33/2021][dl33], [Cabinet Res. 1/2022][cr1-22]. High. The `/30` daily divisor is a convention, **not verified**; keep it configurable.

### 1.4 WPS: deadline and escalation

Ministerial Resolution 340/2026, in force 1 Jun 2026, replaces 598/2022. High: [MOHRE text][mr340], [u.ae][uae-wages].

- Wages for month M are due on **day 1 of month M+1**. Anything later is late.
- Compliant if >= **85%** of total wages due is transferred by then. Per worker, >= 85% is fine only when the gap is lawful deductions.

| Day after due date | Measure |
|---|---|
| 0 | Electronic monitoring starts |
| 2 | Alerts |
| 5 | New work permits suspended |
| 11 | Fine (Cabinet Res. 21/2020) and downgrade to Category 3, for a repeat within 6 months |
| 16 | Automatic labour dispute; permits suspended (25+ workers); executive instrument (< 50 workers) or collective dispute (50+); attachment; travel ban; prosecution notice for repeats |
| 21 | Secondary sources put attachment, travel ban and prosecution here. **Conflict: check Annex 1** |

Fine amounts under 340/2026: not found. The older FAQ said AED 1,000 per worker, capped at AED 20,000.

### 1.5 WPS SIF file layout

Medium: consistent across payroll vendors ([Zoho][sif-zoho], [Payroll Middle East][sif-pme], [Axion][sif-axion]). **No official CBUAE/MOHRE specification was found.** Get the SIF guide from the client's own WPS agent and make the writer configurable per agent.

Plain text, comma separated, no header. One `EDR` per employee, an optional `EVP` directly after its EDR, then one `SCR`.

| # | EDR (employee) | SCR (control) | EVP (optional variable pay) |
|---|---|---|---|
| 1 | `EDR` | `SCR` | `EVP` |
| 2 | Employee ID, 14 digits, zero padded | Employer establishment ID, 13 digits | Employee ID |
| 3 | Employee bank routing code, 9 digits | Employer bank routing code, 9 digits | Routing code |
| 4 | IBAN (23 chars) or WPS card number | File creation date | Housing |
| 5 | Pay start date | File creation time (HHMM) | Conveyance |
| 6 | Pay end date | Salary month (MMYYYY) | Medical |
| 7 | Days in period = end - start + 1 | EDR count | Annual passage |
| 8 | Fixed income | Total salary = sum(fixed + variable) | Overtime |
| 9 | Variable income | `AED` | All other allowances |
| 10 | Unpaid leave days (0 if none) | Employer reference (optional) | Leave encashment |

File name: `<13-digit employer ID><YYMMDD><HHMMSS>.SIF`; date and time should match the SCR.
Validate: EDR count, total, salary month vs pay dates, ID lengths, IBAN checksum.
Conflicts between sources: SCR last (most) vs first; commas vs pipes; AED with decimals vs integer fils; date format (usually YYYY-MM-DD); EVP fields 2-3 inferred.

---

## 2. Licence, permit and certificate register

Build one `compliance_document` entity: type, emirate, authority, number, holder (venue, person, vehicle, event), issue date, expiry, renewal lead time, file, blocking rule. Alert at 90/60/30/14/7/0 days.

### 2.1 Venue

| Document | Default cycle | Dubai | Abu Dhabi | Sharjah / Northern Emirates | Conf. |
|---|---|---|---|---|---|
| Trade licence | 1 year (Dubai up to 4 on request); renew in the last month | DET ([Law 13/2011][law13]) | ADRA/ADDED via [TAMM][tamm-lic] | SEDD; each emirate's DED or municipality | High (Dubai, AD) / Low (rest) |
| Free-zone variant | Per zone | DIFC, DDA, Trakhees, DHCC etc. have their own regulators | ADGM | Zone authority | Medium |
| Tenancy (Ejari / Tawtheeq) | Per lease, usually 1 year | DLD | DMT | Municipality | Medium |
| Food establishment permit / approval | Treat as 1 year | Dubai Municipality (DM) | ADAFSA, needed before opening ([code 29][ad29]) | Municipality | Medium: cycle not confirmed |
| Inspection grade | No expiry; refresh after each inspection | FoodWatch QR grade. **A, B or C** needed for DM permits | Zadna rating | None found | High |
| Non-halal (pork) permit | 1 year, AED 200 (2020 fee) | DM. **Stand-alone restaurants cannot serve pork**; 5-star hotels can | ADAFSA extra permission | Municipality | High (Dubai) |
| Civil defence certificate | Treat as 1 year | DCD | ADCDA | Emirate civil defence | Medium: cycle not confirmed |
| Hassantuk alarm subscription | **1 year, mandatory** | DCD | MOI / ADCDA | MOI | High ([DCD][dcd-h]); equipment replaced every 5 years |
| Fire system and hood maintenance contract | 1 year | DCD-approved firm | ADCDA-approved | same | Low |
| LPG / gas certificate | Treat as 1 year | DCD / gas supplier | ADCDA / supplier | same | Low |
| CCTV approval and maintenance | 1 year | SIRA | MCC (formerly ADMCC) | Police (Sharjah "Raqib", RAK "Himaya") | Medium |
| Alcohol licence | **1 year** | DET; fee AED 25,000 for a club or restaurant (2016 schedule) | DCT; renew **4 weeks before expiry**; AED 10,000 hotel, 25,000 independent (2021) | RAK: RAKTDA. Sharjah: not available. Others unverified | High (AD) / Medium |
| Shisha / smoking-area permit | **1 year** | DM ([GU119][gu119], [GU118][gu118]) | DMT/ADDED (unconfirmed) | **Sharjah: banned** | High (Dubai) / Medium |
| Outdoor seating | Dubai 6-12 months; AD 1 year | **RTA** for public pavement ([service 330][rta330]); DM guideline | DMT via [TAMM][tamm-seat]; AED 10,000 deposit; fines AED 5,000 / 3,000 | Municipality | High |
| Signboard / advertising | Treat as 1 year | DET/DM | DMT | Municipality | Low: no official source found |
| Recurring entertainment (DJ, band, shows) | **Up to 3 months** | DET activity permit ([DET][det-act]) | DCT Events Licensing System | Local tourism body | High (Dubai) |
| One-off event | Per event | DET event permit, plus separate ticketing permit | DCT | same | High |
| DET ePermits account | 1 year, AED 300 + 20 | DET | - | - | High |
| Music licence | 1 year | Federal: Music Nation, Emirates Music Rights Association | same | same | Medium: **collection postponed** |
| Ramadan daytime permit | Per season | Not required since 2021 | Not required (year disputed, 2019 or 2024) | **Sharjah: AED 3,000** cook/takeaway; **AED 500** pre-iftar display | High (Sharjah) / Medium |
| Extended / 24-hour permit | Per season or year | Not found | Hours are set inside the alcohol licence | Sharjah issues Ramadan/Eid extensions | Low |
| Waste, used oil, grease trap, pest, water tank contracts | 1 year | DM-approved firms, linked in FoodWatch | Tadweer | Municipality | Medium |

Dubai event rules: trade licence must be valid at least 4 weeks before the event; performer name in Arabic and English, passport, nationality, profession; amendments AED 500 (restaurants) or 800 (hotels).

### 2.2 People and vehicles

| Document | Cycle | Rule | Conf. |
|---|---|---|---|
| Occupational health card | **1 year**; Dubai: renew within 30 days of expiry, AED 300 penalty | Dubai DM, RAK and Sharjah municipalities; Abu Dhabi ADPHC (secondary) | High (Dubai, old page) |
| Dubai PIC certificate | **5 years** | At least 1 full-time on-site PIC. High-risk, ready-to-eat or raw food: **a certified PIC on every shift**. Replacement named within **30 days**, certified within **45 days** | High ([Code][fc13], [GU64][gu64]) |
| Dubai basic food safety | No expiry; refresher every **3 years** (GU64) or 1 year (2013 Code) | **Conflict.** Default 3 years, warn at 1 | High |
| Abu Dhabi EFST | 3 years (news), 5 or 2 years (blogs) | Mandatory for all food handlers | Requirement High, validity **Low** |
| Sharjah GHP (SFSP) | Validity not found | Every handler plus at least 2 managers; SFSP implemented and documented | High ([manual][shj-manual]) |
| RAK Food Safety In-charge | Validity not found | 1 per site, **present during all working hours**, certificate displayed at the entrance | High ([RAK FSI, Oct 2025][rak-fsi]) |
| Ajman health supervisor | Validity not found | APHP certificate + health card | Medium ([Ajman][ajman-sup]) |
| Work permit + health insurance | 2 years, policy must cover the whole permit | Worker cannot be charged | High ([MR 504/2026][mr504]) |
| Delivery rider permit | 2 years (secondary) | Mandatory from **1 Jan 2027** | High (rule) / Medium (term) |
| Food transport vehicle permit (Dubai) | 1 year | DM, issued at testing centres | High |

### 2.3 CCTV

| Emirate | Retention | Conf. |
|---|---|---|
| Dubai (SIRA) | Restaurant document: 30 days; 2025 manual: 31 days. **Use 31.** >= 10 fps. Entrances, exits, reception, cash desk, seating; alcohol service and store if licensed. No audio without approval | High ([restaurants][sira-r], [2025 manual][sira-25]) |
| Abu Dhabi (MCC) | 30 / 90 / 180 days by category; restaurants not named; hotels 180 | Medium ([UBM][ubm]) |
| Sharjah | Municipality (2020): **6 months**, no deletion without approval. Vendors say 30 days for police | Medium, conflict |
| Ajman, RAK, UAQ, Fujairah | Not found | - |

---

## 3. Food safety

| ID | Rule | Who / where | Effective | Software must | Conf. |
|---|---|---|---|---|---|
| FS1 | All food safety records, documents and certificates kept on FoodWatch | DM, Dubai | [2019 circular][fw-circ] | Record everything FoodWatch needs and export it. No public API was found, so plan export or assisted entry; ask DM for integration | High |
| FS2 | A digital record counts only if it is **traceable to a user, has a system time stamp for create and modify, and a location where required** | DM ([GU63][gu63]) | 2022 | Append-only audit log: user, device, server time, location. No silent edits or back-dating | High |
| FS3 | About 4-5 temperature records a day plus hourly hot-holding checks; at least 4 receiving checks a day; **every rejection and deviation recorded** | DM ([FoodWatch][fw]) | Current | Scheduled checks, probe entry, out-of-limit blocks until corrective action is logged | High |
| FS4 | Buy only from approved suppliers; check their FoodWatch status | DM | Current | Supplier approval status, licence expiry, block POs when lapsed | High |
| FS5 | Digital pest contract; **no paper grease-trap records**; cleaning, illness and hygiene checks via Foodwatch Connect | DM | Current | Contractor register, visit log, illness and fitness-to-work log | High |
| FS6 | Water tanks cleaned at least **twice a year** by a DM-approved firm; inspected monthly | DM ([GU17][gu17]) | Current | 6-month recurring task with certificate upload | High |
| FS7 | Grease trap required for restaurants ([Local Order 8/2002][lo8]). Cleaning interval: secondary sources mostly say **twice a month**, others 1-3 months | DM | 2002 | Recurring task, default 14 days, configurable | Rule High, interval **Low** |
| FS8 | HACCP-based food safety system for **all** food businesses | ADAFSA, Abu Dhabi ([code 29][ad29]) | Current | HACCP plan, critical limits, diary with "management by exception" | High |
| FS9 | Zadna rating displayed (4 levels, QR) | ADAFSA | 2023 | Store rating and history; remind to display | High ([ADAFSA][zadna]); no 2025-26 update found |
| FS10 | Track food, keep supplier and batch data, withdraw and recall unsafe food, notify the authority | Federal Law 10/2015 ([text][fl10]), Art. 9 | 2015 | Lot-level stock, one-click recall trace: supplier batch to prep batch to orders | High |
| FS11 | Penalties: harmful food >= 3 months' prison and >= AED 100,000; breach of technical rules AED 10,000-100,000; pork/alcohol food without permission up to AED 500,000 | Federal | 2015 | Show severity in compliance alerts | High / Medium (pork) |
| FS12 | "Transparent Kitchen": AI cameras, register on DM platform, log corrective action when flagged; about 3 repeats in a day alerts an inspector | DM, Dubai | All restaurants in **2027** per [Gulf News][tk-gn]; the official release says "participate" | Corrective-action queue now; camera integration later | Medium |
| FS13 | Sodium, sugar and fat caps for 8 **packaged** food categories; fines AED 5,000-500,000 | MoHAP, federal | Phased Oct 2026 to 31 Dec 2030 | Only for venues selling packaged or retail bakery goods | Medium ([Gulf News][mohap]) |

### 3.1 Menu content: allergens, calories, pork, language

| ID | Rule | Where | Effective | Software must | Conf. |
|---|---|---|---|---|---|
| M1 | Menus **printed in Arabic and English**; dishes with allergens or non-halal ingredients clearly identified | Dubai ([Code][fc13]) | 2013 | Both languages required before publish. Print-ready bilingual PDF always available: **do not rely on QR only** | High |
| M2 | Allergen information displayed or given on request, however small the amount | Dubai | 2013 | Allergens roll up from ingredients to dish; shown on QR, POS and KDS | High |
| M3 | Non-halal items flagged on the first page and **not mixed** with other dishes; bilingual "Pork products only" sign | Dubai | 2013 | Separate non-halal section, separate KDS station and utensils flag | High |
| M4 | Bold "PORK", "ALCOHOL" or "NON HALAL" on the menu | RAK ([Food Code][rak-fc]) | 2024 upload | Mandatory ingredient flags, including alcohol used in cooking; apply in all emirates | High |
| M5 | Calories (kcal) per item on **all** menus: booklets, online, kiosks, drive-through, flyers; plus average daily intake for adults and children; macros on request | Abu Dhabi, all ready-to-eat outlets ([ADMO][ad-cal]) | **1 Jun 2027** | Recipe-based kcal, mandatory field for Abu Dhabi, reference statement block | High; exact wording and font not found |
| M6 | Outlets open less than 6 months exempt; 5 approved tools incl. SEHHI calculator | Abu Dhabi | same | Store calculation method per item | High |
| M7 | Calories voluntary since the 2019 rule was deferred. If shown: "Calories"/"Cal" beside name or price, font not smaller, statement using **2,000** (13+) and **1,500** (4-12); keep evidence | Dubai ([guide][dm-cal]) | Nov 2020 | Optional toggle that enforces the format and stores evidence | High (format) / Medium (status) |
| M8 | At least **1 healthy option per menu category**; **50%** of children's items; SEHHI logo; ADPHC approves recipes; re-submit after changes. Buffets without a menu exempt | Abu Dhabi, DCT-licensed outlets, Circular 7/2026 | In force 1 Jul, enforced **1 Oct 2026** | Count per category, block publish below minimum, recipe change resets approval | Medium ([Aletihad][al-7]); title confirmed on [DCT list][dct-circ] |
| M9 | If salt is offered it must contain at least **25% potassium chloride**; proof of purchase and use | Abu Dhabi, same outlets, Circular 8/2026 | 1 Oct 2026 | Tag compliant salt SKU, keep invoices | Medium ([Aletihad][al-8]) |
| M10 | Nutri-Mark A-E front-of-pack grade | Abu Dhabi QCC, packaged goods | Planned 1 Jun 2025, **then delayed; no mandatory date found** | Optional field only | Low |

**Allergen list (conflict).** Implement this superset and flag which are mandatory:

- Confirmed in a Dubai Municipality document ([schools guideline][dm-school]): gluten cereals (wheat, rye, oats, barley, spelt), crustaceans, eggs, fish, peanuts, soybeans, milk, tree nuts, sesame.
- Secondary sources for GSO 9 / GSO 2810:2025 add: celery, mustard, sulphites (> 10 mg/kg), molluscs, lupin (14 total). UAE adoption date not found.
- "Food Code 2.0" (v12, July 2023) reportedly lists 12 or 14. **No official notice that it is in force was found**; the 2013 Code is what DM still hosts.

---

## 4. Tourism, entertainment, age and hours

| ID | Rule | Who / where | Software must | Conf. |
|---|---|---|---|---|
| T1 | DET classification applies to hotels; a restaurant is a hotel "facility" ([Decree 17/2013][d17]). **No stand-alone restaurant classification or reporting duty found** | DET, Dubai | Venue attribute: stand-alone, hotel outlet, free zone | Medium |
| T2 | DCT issues "tourism restaurant" and floating restaurant licences. Old manual has Class A and B (2007, may be obsolete) | DCT, Abu Dhabi | DCT licence flag drives M8, M9 and alcohol rules | High / Low (classes) |
| T3 | Under **21** not admitted to discos, bars or nightclubs serving alcohol; people in **UAE/GCC national dress** not admitted | DCT ([2024 manual][dct-man]) | Door module: age pass/fail, policy prompt | High |
| T4 | 2024 manual barred music events in commercial restaurants and required permission for any performer. Circular 9/2025 changed the topic; **text not seen** | DCT | Performer and permit required before an event is published | High (2024) / unknown (2025) |
| T5 | Ticketed events need a ticketing permit and an approved ticket seller; late fee within 24 h | DET | Do not sell tickets natively in Dubai without DET approval; store permit number on the event | High ([DET][det-tix]) |
| T6 | Alcohol-venue hours are those **approved in the licence**, extensions on request | DCT | Per-licence service window; POS blocks alcohol outside it | High |
| T7 | Dubai closing time: about 3 am in practice (2021 circular); 4 am extensions unconfirmed | DET | Configurable, no default block | Low |
| T8 | Discrimination by religion, belief, sect, race, colour, ethnic origin or gender is a crime (Decree-Law 34/2023) | Federal | No such fields in guest lists or door-refusal reasons; fixed refusal codes | Medium; whether nationality is covered is unclear |

---

## 5. Consumer protection

| ID | Rule | Where / since | Software must | Conf. |
|---|---|---|---|---|
| C1 | Invoice in **Arabic**; other languages may be added | Federal Law 15/2020 | Bilingual receipt, Arabic cannot be switched off | High |
| C2 | Invoice shows: supplier name, address, contacts; date; description; quantity and unit; price in AED; delivery/service date; commercial registration no.; tax no. if any; warranty and serial where relevant | [Cabinet Res. 66/2023][cr66], Art. 5, 14 Oct 2023 | Receipt template validation | High |
| C3 | Prices displayed clearly; no surprise add-ons. Breaches AED 50,000 or 100,000 up to 1 million (sources differ) | same | Show every mandatory charge before order confirmation | High / Medium |
| C4 | No extra charge for paying by credit card | same, Art. 5(3) | No card-surcharge option | Medium |
| C5 | Service charge: authorities said it is **illegal outside hotels** (2010, 2018); hotel outlets up to 10%; DIFC has its own rules. No current DET text | UAE / Dubai | Off by default; enable only for hotel or free-zone venues, disclosed on menu and bill | Medium, old |
| C6 | Minimum charge: **no UAE ban found** (the widely quoted ban is Qatar's) | - | Allow with mandatory disclosure at booking, menu and bill | Low |
| C7 | QR-only menus: no specific rule found, but see M1 | - | Printed menu on request | Low |
| C8 | Delivery platforms: itemise food, delivery, service fee and tax before checkout; refund undisclosed fees within 7 working days; **tips go 100% to the rider** | DCCPFT Dubai, 2025 | Same breakdown in own online ordering; ring-fence rider tips | Medium ([Caterer][dccpft]) |
| C9 | Online sellers publish licence, address, contacts, prices, terms and return rules, and give a detailed digital invoice | Decree-Law 14/2023 ([text][dl14]); fines from Cabinet Res. 200/2025 | Storefront footer and terms page generated from venue profile | High / Medium |
| C10 | Marketplaces are liable for third-party sellers | [Cabinet Res. 166/2026][cr166], amends Arts. 9, 40, 41 | Matters if the platform sells for venues under its own brand. Take legal advice | Medium |

Refunds: no food-specific rule found. Log every void, refund and complaint with reason.

---

## 6. Environment

| Scope | In force | Products | Conf. |
|---|---|---|---|
| Federal (Ministerial Decision 380/2022) | 1 Jan 2024 | All plastic shopping bags, biodegradable included | High ([MOCCAE][moccae]) |
| Federal | **1 Jan 2026** | Cups and lids, cutlery, chopsticks, plates, straws, stirrers, styrofoam food boxes; **any bag < 50 microns, paper included** | High |
| Dubai (Exec. Council Res. 124/2023) | 1 Jan 2024 / 1 Jun 2024 | Plastic bags / all single-use bags **< 57 microns** | High ([text][ecr124]) |
| Dubai | 1 Jan 2025 (full enforcement 1 Jun 2025) | Stirrers, table covers, styrofoam cups and boxes, straws, cotton buds | High |
| Dubai | 1 Jan 2026 | Plastic plates, food containers, tableware, cups and lids. Fine AED 200, doubled on repeat, max 2,000 | High |
| Abu Dhabi | 1 Jun 2022 | Plastic bags. Styrofoam date not verified | Medium |
| UAQ / Sharjah, Ajman, RAK | 1 Jan 2023 / Jan 2024 | Plastic bags | Medium |
| Fujairah | Not found; federal ban applies | - | - |

- **Bag charge:** Dubai's 25 fils charge ended 31 May 2024 when the ban started. No current mandatory charge found in any emirate. Support an optional bag fee.
- **Federal 2027 phase:** none found.
- **Software must:** tag packaging SKUs by material and thickness, block banned SKUs in purchasing per emirate, exempt recycled-in-UAE products.
- **Food waste:** u.ae says hotels, hypermarkets and **big restaurants must sort waste**, food included (no date or size threshold; High for the text). No mandatory reporting or donation rule found; ne'ma is voluntary. A "200 kg/day reporting" claim for Dubai is vendor-only (Low). Build waste logging with reasons and weights, not as a legal filing.
- **Used cooking oil:** keep licensed collector contract, collection date, litres and manifest. No official interval or price rule found.

---

## 7. Labour

See sections 1.3-1.5 for formulas and WPS.

| ID | Rule | Effective | Software must | Conf. |
|---|---|---|---|---|
| L1 | Federal Decree-Law 23/2026 amends the labour law: fictitious firms AED 200,000-1 million; absence caused by forced labour is not "absconding"; Cabinet may add maternity leave. No change to overtime or gratuity found | **1 Jan 2027** | Keep leave types configurable | High ([MOHRE][dl23]) |
| L2 | Emirati minimum wage **AED 6,000/month** | 1 Jan 2026, enforced 1 Jul 2026 | Payroll validation | High ([MOHRE][emw]) |
| L3 | 50+ staff: +2 points a year of Emiratis in skilled jobs, 10% by end 2026; shortfall **AED 10,000 per month per position** in 2026. 2027 target not published as of Nov 2026 | 2022-2026 | Headcount and skilled-ratio dashboard | High ([u.ae][emir]) |
| L4 | **20-49 staff** in 14 sectors incl. accommodation and hospitality: 1 Emirati in 2024, +1 in 2025, **maintain from 2026**. Missed: AED 96,000 / 108,000 | 2024- | Alert at 20 and 50 staff per establishment | High. Whether a stand-alone restaurant's activity code is listed: check annex of [MR 455/2023][mr455] |
| L5 | Outdoor work ban **12:30-15:00, 15 Jun-15 Sep**. Riders **cannot be forced** to work then | Yearly | Own-rider scheduling: opt-in only in that window | Medium |
| L6 | Riders: no backpacks, no passenger, uniform, carry professional permit, log in to the approved vehicle system | **1 Jan 2027**, [Cabinet Res. 174/2026][cr174], Art. 10 | Block dispatch if permit missing or expired | High |
| L7 | Dubai: no delivery bikes in the fast lane(s) since 1 Nov 2025 (AED 500/700); rider certificate; age 21-55 and bike max 4 years (2022 guideline). Abu Dhabi: banned on roads of 120 km/h and above since 15 May 2026 | as stated | Rider and vehicle register; realistic delivery-time promises | Medium |
| L8 | Health insurance required to issue or renew any permit; employer pays | 1 Jan 2025 all emirates; MR 504/2026 | Policy expiry per worker | High |
| L9 | Tips and service charge: **no statutory pooling or distribution rule found**; not part of gratuity base | - | Transparent tip-pool policy, per-employee ledger, kept out of basic wage | Medium |
| L10 | Under-21s may not sell, serve or handle alcohol | Abu Dhabi, DCT 3/2021 | Role and station check by date of birth | High |
| L11 | Hours register: no exact format found | - | Clock-in/out with breaks; keep with employee file | - |

---

## 8. Data protection and marketing

| ID | Rule | Where | Software must | Conf. |
|---|---|---|---|---|
| P1 | PDPL (Federal Decree-Law 45/2021) in force since 2 Jan 2022. **Executive Regulations still not issued** (checked by secondary sources 3 Dec 2026); companies get 6 months after issue | Onshore UAE | Build to PDPL now | High (law) / Medium (status) |
| P2 | Regulator: the UAE Data Office was merged into a new **Artificial Intelligence and Data Authority** (announced 14 Jun 2026) | Federal | Configurable breach contact | Medium |
| P3 | Consent must be specific, clear, unambiguous, by positive action; rights to access, correct, erase; delete or anonymise once the purpose ends; keep a processing record; breach notice to regulator and to individuals (deadline undefined) | PDPL ([text][pdpl]) | Consent ledger, self-service erase and export, retention jobs, processing register, breach log | High |
| P4 | **Health data is sensitive.** Allergies reveal health status | PDPL | Separate explicit consent; encrypted fields; show only the order's allergens to kitchen; never use for marketing | High (definition) / our reading (allergies) |
| P5 | Health-data law (Federal Law 2/2019) bans storing health data abroad and needs 25-year retention. Aimed at the health sector; **whether it reaches restaurant allergy notes is unresolved** | Federal | Host personal data in the UAE by default | Medium; legal advice needed |
| P6 | General data residency: no blanket PDPL rule found; cross-border transfer conditions apply | Federal | Region setting, UAE default | Medium |
| P7 | DIFC: own law; direct court claims since 15 Jul 2025. ADGM: own regulations; breach notice within 72 h where feasible | Free zones | Legal-regime field per venue | Medium |
| P8 | Marketing SMS: **prior explicit consent**, storable; free opt-out in every message; only **07:00-21:00** | TDRA ([FAQ][tdra-faq]) | Consent proof (time, wording, channel), opt-out link, quiet hours | High |
| P9 | Telemarketing: calls **09:00-18:00** only; max once a day and twice a week after no answer; Do Not Call Register; prior approval; call recording notice. Definition **includes marketing texts and social-media messages** | [Cabinet Res. 56/2024][cr56]; fines in 57/2024 (no approval: AED 75,000 first offence) | Default all marketing incl. WhatsApp to 09:00-18:00 and frequency caps; DNCR check | High; application of hours to WhatsApp unclear |
| P10 | "AD-" sender prefix for marketing SMS | TDRA | Sender ID field | Low (vendor) |

---

## 9. Alcohol, nightlife, shisha

| ID | Rule | Where | Software must | Conf. |
|---|---|---|---|---|
| A1 | Supplying alcohol to anyone under **21** is a crime: up to 1 year and/or AED 100,000. **Checking a passport or official ID is a defence** | Federal Decree-Law 31/2021, Art. 363(4) | ID-check prompt on the first alcohol line; log who checked, when, document type, pass/fail. Do not store the ID image | Medium (law firms) |
| A2 | Legal age 21 | Dubai ([Visit Dubai][visit]), Abu Dhabi, other emirates (Gulf News) | 21+ default everywhere. RAK reported as 18 since 2026-01-01 (trade press, see file 01 section 4): keep it a per-emirate setting, default 21 until the official circular is seen | High (Dubai, AD) |
| A3 | Sharjah: no alcohol sales | Sharjah | Alcohol module disabled | Medium, no official text seen |
| A4 | No free drinks offers, no multi-drinks for one price, no "all you can drink" | Abu Dhabi, DCT 3/2021 | Promotion engine blocks these for alcohol. Check current practice for brunch packages with DCT | High (2021; still in force not confirmed) |
| A5 | Keep records of alcohol **bought, sold and stored**; inspectors may visit stores at any time; periodic reports on request | Abu Dhabi | Alcohol stock ledger and report | High |
| A6 | Serve only inside licensed areas, by trained staff, with food available | Abu Dhabi | Zone flag on tables | High |
| A7 | Advertising alcohol: AED 20,000. Serving without a permit: AED 500,000 | Dubai, [Decree 1/2016][d1-16] | CRM blocks alcohol in campaigns; alcohol hidden on public menus by default | High (2016 schedule) |
| A8 | Ramadan: nightclubs close, no live music, background music only | Dubai, past-year practice | Ramadan mode, confirmed each year from the circular | Low for 2027 |
| A9 | Dry days: no current official list found | - | Calendar of no-alcohol days set by admin | - |
| S1 | No shisha or tobacco to under **18**; sign at the entrance; not served outside the licensed premises | Federal [Cabinet Decision 24/2013][cd24] | 18+ check, shisha items dine-in only, never in delivery | High |
| S2 | Cafes: 10:00-24:00; 150 m from homes, schools, mosques; at least 200 sq m, unless specially licensed | Federal 2013 | Service window default, override with special licence | High / Medium (hours) |
| S3 | Smoking area: occupancy limit per permit, approved layout kept on site, no shisha in cabins closed on 3 or more sides | Dubai GU118 | Seat cap per zone, document store | High |
| S4 | Shisha cafes banned | Sharjah (Emiri Decree 1/2000) | Shisha module disabled | Medium |

**Music fees (MR 136/2026), when collection starts:** restaurant up to 50 seats AED 1,500; 51-100 AED 2,700; 101-200 AED 4,800; venues with DJ or entertainment capped at AED 8,000 a year. Medium: sources differ on tiers ([Khaleej Times][music]).

**Sharjah Ramadan permits (2026):** AED 3,000 allows daytime cooking and takeaway only, no dine-in; AED 500 allows display from 3 hours before iftar in closed glass cases at least 100 cm high. High ([Sharjah 24][shj-ram]).

---

## 10. Not verified or in conflict

1. **Whether Dubai Food Code 2.0 is in force**, and its allergen list (9, 12 or 14).
2. **FoodWatch API**: none found. Integration may require a DM agreement.
3. **Transparent Kitchen**: mandatory 2027 date, camera specification and fines. Press only.
4. **SIF format**: no official specification seen.
5. **MR 340/2026 Annex 1**: day 16 vs day 21 measures; fine amounts.
6. **EFST validity** (2, 3 or 5 years) and Sharjah, RAK, Ajman training validity.
7. **Dubai food handler refresher**: 1 or 3 years.
8. Retention period for temperature, cleaning and HACCP logs, in any emirate.
9. Grease-trap interval; used-oil rules; probe calibration rules.
10. **Abu Dhabi calories**: daily-intake wording, font, penalties, duties of third-party delivery apps.
11. Text of DCT Circulars 7, 8 and 9 (commercial restaurants, 9/2025).
12. Dubai service charge and minimum charge: no current DET text. Dubai closing times and late permits.
13. Dubai rules for stand-alone restaurants with alcohol: blogs disagree; the official basis seen is the 2016 fee schedule.
14. CCTV retention for restaurants in Abu Dhabi and Sharjah; nothing for the other four emirates.
15. Alcohol, entertainment, food-training, outdoor seating and signage rules in **Ajman, UAQ and Fujairah**; only RAK is partly covered.
16. Renewal cycles for food permits, civil defence and gas certificates, signage.
17. Emiratisation: 2027 target; whether restaurant activity codes fall under the 20-49 rule.
18. Whether restaurant allergy notes count as "health information" under Federal Law 2/2019.
19. Ramadan 2027 circulars (Ramadan is expected around February 2027): re-check in January.

**Next step to close most of these:** open the originals. Hosts needed: `dm.gov.ae`, `dmpmedia.dm.gov.ae`, `foodwatch.dm.gov.ae`, `mohre.gov.ae`, `uaelegislation.gov.ae`, `dlp.dubai.gov.ae`, `dct.gov.ae`, `adafsa.gov.ae`, `mun.rak.ae`, `portal.shjmun.gov.ae`, `sira.gov.ae`, `tdra.gov.ae`, `u.ae`, `dubaidet.gov.ae`, `tamm.abudhabi`, `mediaoffice.abudhabi`, `moet.gov.ae`, `moccae.gov.ae`.

[fc13]: https://dmpmedia.dm.gov.ae/uploads/2024/10/Food-Code-2013-English.pdf
[fw]: https://foodwatch.dm.gov.ae/
[fw-circ]: https://dmpmedia.dm.gov.ae/uploads/2020/03/Foodwatch-circular.pdf
[gu63]: https://dmpmedia.dm.gov.ae/uploads/2022/12/DM-FSD-GU63-Requirements-for-food-transportation-and-delivery-vehicles-guidelines-3.pdf
[gu64]: https://dmpmedia.dm.gov.ae/uploads/2022/12/DM-FSD-GU64-Requirements-for-Integrated-Training-Management-System-for-Food-Establishments-1.pdf
[gu17]: https://dmpmedia.dm.gov.ae/uploads/2025/02/DM-HSD-GU17-DW2_Technical-Guidelines-for-Quality-of-Unbottled-Drinking-Water_V1.pdf
[gu118]: https://dmpmedia.dm.gov.ae/uploads/2022/09/Technical-Guideline-for-Compliance-of-Designated-Smoking-Areas-in-the-Emirate-of-Dubai-DM-HSD-GU118-SSP2_V_6.pdf
[gu119]: https://dmpmedia.dm.gov.ae/uploads/2025/01/DM-HSD-GU119-IAQ_Technical-Guidelines-for-Indoor-Air-Quality-for-Healthy-Life_V2.pdf
[dm-cal]: https://dmpmedia.dm.gov.ae/uploads/2021/04/Guide-for-Calorie-Declaration-in-Food-Establishments-v30-22-Nov-2020.pdf
[dm-school]: https://dmpmedia.dm.gov.ae/uploads/2020/11/Guidelines-and-Requirements-for-Food-and-Nutrition-in-Schools-in-Dubai.pdf
[lo8]: https://dlp.dubai.gov.ae/Legislation%20Reference/2002/Local%20Order%20No.%20(8)%20of%202002%20Concerning%20Sewerage,%20Irrigation,%20and%20Water.html
[ad22]: https://www.adafsa.gov.ae/CMS/Guidelines/LOCAL%20restaurant%20Chain%2022.pdf
[ad29]: https://www.adafsa.gov.ae/CMS/Guidelines/292019.pdf
[zadna]: https://www.adafsa.gov.ae/en/mediahub/news/Pages/Evaluation-Zadna.aspx
[shj-manual]: https://portal.shjmun.gov.ae/SiteAssets/Education/PDF/Food_Control_Manual.pdf
[shj-ram]: https://sharjah24.ae/en/Articles/2026/02/10/KMR13
[rak-fc]: https://mun.rak.ae/wp-content/uploads/2024/09/8-FCS-Requirements-for-Food-Establishments-FOOD-CODE.pdf
[rak-fsi]: https://mun.rak.ae/home/open-data/rules-regulations/public-health-administration/
[ajman-sup]: https://www.am.gov.ae/en/services/health-supervision-staff-accreditation-request/
[cr26]: https://uaelegislation.gov.ae/en/legislations/1160
[fl10]: https://uaelegislation.gov.ae/en/legislations/1161
[tk-gn]: https://gulfnews.com/business/gitex-2026-dubai-restaurant-kitchens-to-go-under-ai-watch-from-2027-1.500776543
[mohap]: https://gulfnews.com/uae/health/uae-sets-up-to-dh500000-fine-for-food-exceeding-salt-sugar-limits-1.500700497
[ad-cal]: https://www.mediaoffice.abudhabi/en/health/healthy-living-and-abu-dhabi-registration-authority-introduce-menu-labelling-policy-to-support-informed-consumer-choices/
[al-7]: https://en.aletihad.ae/news/uae/4684084/abu-dhabi-makes-healthy-menu-options-mandatory-at-hotel-rest
[al-8]: https://en.aletihad.ae/news/uae/4687372/abu-dhabi-requires-hotel-restaurants-to-swap-table-salt-for
[dct-circ]: https://dct.gov.ae/en/media.centre/circulars.aspx
[dct3-21]: https://dct.gov.ae/DataFolder/Circulars/Circular%203_2021%20_Standards%20to%20enable%20licensing%20of%20alcoholic%20beverages%20in%20Abu%20Dhabi.pdf
[dct-man]: https://dct.gov.ae/DataFolder/Licensing%20Handbook.pdf
[law13]: https://dlp.dubai.gov.ae/Legislation%20Reference/2011/Law%20No.%20(13)%20of%202011.html
[tamm-lic]: https://www.tamm.abudhabi/en/life-events/business/ManageyourLicencescertificates/Commerce-Industry/requestforrenewalofeconomiclicence
[tamm-seat]: https://www.tamm.abudhabi/en/life-events/business/culture-tourism/events-entertainment/RequesttoRenewaPermitforTemporaryOutdoorSeating
[rta330]: https://www.rta.ae/wps/portal/rta/ae/home/rta-services/service-details?serviceId=330
[dcd-h]: https://www.dcd.gov.ae/portal/en/e-services/service-smart-dubai-dubai-civil-defence
[det-act]: https://www.dubaidet.gov.ae/en/our-services/for-consumers-and-students/apply-for-an-activity-permit
[det-tix]: https://www.dubaidet.gov.ae/en/our-services/for-consumers-and-students/apply-to-sell-event-tickets
[d17]: https://dlp.dubai.gov.ae/Legislation%20Reference/2013/Decree%2017%20of%202013.html
[d1-16]: https://dlp.dubai.gov.ae/Legislation%20Reference/2016/Decree%20No.%20(1)%20of%202016%20Approving%20Fees%20and%20Fines%20of%20Government%20Entities%20in%20the%20Emirate%20of%20Dubai.html
[sira-r]: https://www.sira.gov.ae/assets/download/bddff248/Security%20Conditions%20and%20Requirements%20of%20Restaurants.pdf.aspx
[sira-25]: https://dlp.dubai.gov.ae/Legislation%20Reference/2025/Administrative%20Resolution%20No.%20(13)%20of%202025%20System%20Manual.html
[ubm]: https://www.ubm.ae/news/admcc-cctv-requirements-abu-dhabi
[cr66]: https://uaelegislation.gov.ae/en/legislations/2157
[cr166]: https://www.moet.gov.ae/en/consumer-protection-legislations
[dl14]: https://www.moet.gov.ae/en/web/guest/laws
[dccpft]: https://www.caterermiddleeast.com/news/dubai-issues-new-guidelines-for-online-food-delivery-platforms-and-partner-restaurants
[moccae]: https://moccae.gov.ae/en/media-center/news/16/12/2025/uae-advances-global-climate-leadership-at-g20-ecswg-ministerial-meeting-launches-agri-business-97e1d
[ecr124]: https://dlp.dubai.gov.ae/Legislation%20Reference/2023/Executive%20Council%20Resolution%20No.%20(124)%20of%202023%20Regulating%20the%20Use%20of%20Single-use%20Products.html
[mr340]: https://www.mohre.gov.ae/assets/download/105a9133/Ministerial%20Resolution%20No.%200340%20of%202026.pdf.aspx
[uae-wages]: https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/payment-of-wages
[uae-hours]: https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/working-hours
[uae-eos]: https://u.ae/en/information-and-services/jobs/sector-of-employment/employment-in-the-private-sector/end-of-service-benefits-for-employees-in-the-private-sector
[dl33]: https://uaelegislation.gov.ae/en/legislations/1541/download
[cr1-22]: https://uaelegislation.gov.ae/en/legislations/1547/download
[dl23]: https://www.mohre.gov.ae/en/media-center/news/17/12/2026/uae-government-issues-federal-decree-law-amending-certain-provisions-of-federal-decree-law
[emw]: https://www.mohre.gov.ae/en/media-center/news/31/12/2025/mohre-raises-minimum-wage-for-emiratis-in-the-private-sector-to-aed-6000-per-month-effective-1
[emir]: https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/emiratis-employment-in-private-sector
[mr455]: https://www.mohre.gov.ae/assets/download/5e3f93f6/Ministerial%20Resolution%20No.%20455%20of%202023_638945684757690218.pdf.aspx
[mr504]: https://mohre.gov.ae/assets/download/22d1c7aa/Ministerial%20Resolution%20No.%20504%20of%202026%20Concerning%20the%20Procedures%20or%20Subscribing%20to%20Health%20Insurance%20for%20Workers%20Employed%20by%20Private%20Sector%20Establishments%20and%20Domestic%20Workers.pdf.aspx
[cr174]: https://uaelegislation.gov.ae/en/legislations/4658
[sif-zoho]: https://www.zoho.com/en-ae/payroll/academy/compliance/wps-sif-file-format.html
[sif-pme]: https://payrollmiddleeast.com/wps-sif-file-format-uae/
[sif-axion]: https://axionerp.co/blog/wps-sif-file-format-guide
[pdpl]: https://uaelegislation.gov.ae/en/legislations/1972/download
[tdra-faq]: https://tdra.gov.ae/en/FAQs
[tdra-policy]: https://tdra.gov.ae/-/media/About/regulations-and-ruling/EN/cellular-phone-spam-regulatory-policy-English.ashx
[cr56]: https://uaelegislation.gov.ae/en/legislations/2519/download
[visit]: https://www.visitdubai.com/en/plan-your-trip/practical-information
[cd24]: https://uaelegislation.gov.ae/en/legislations/1205/download
[music]: https://www.khaleejtimes.com/business/new-uae-music-fees-businesses-to-pay-from-dh1500-to-dh50000-a-year
