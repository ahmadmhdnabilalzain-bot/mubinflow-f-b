# UAE F&B software: competitors, gaps, master feature checklist, pricing

Research date: 2027-01-01. Scope: restaurants, cafes, bars, nightclubs and cloud kitchens in the UAE.

## 0. Read this first: how far to trust this document

**Vendor pages were not opened directly.** The research session's network policy blocked direct page loads (foodics.com and sapaad.com were both refused, and the policy allows only package registries). Everything below comes from a web-search tool that returns extracts of the cited pages. Where possible the search was restricted to the vendor's own domain. So:

- A price marked **A** was read from an extract of the vendor's page, not from the live page. Re-check it before quoting it in sales material.
- "Nothing found" means no extract mentioned it. It does not prove the feature is missing.
- Reddit could not be searched at all. App-store coverage is thin.

**Confidence grades**

| Grade | Meaning |
|---|---|
| A | Extract from the vendor's own page or official documentation |
| B | Two or more third-party sources agree, or one credible third party |
| C | One third party, a competitor's marketing page, or sources that conflict |
| INF | Our inference or recommendation, not a sourced fact |
| BK | Analyst background knowledge, not checked in this session |

USD to AED uses 3.6725. Prices exclude 5% VAT unless stated.

---

## 1. Executive summary

1. **The UAE market is crowded, and entry prices are low.** Published entry prices run from free (TajerGo, Loyverse, TABZ Zero) through about AED 125/month (Petpooja, AED 1,500/year) to AED 199/month (Foodics Starter). We will not win on being cheap. [A/B]
2. **Foodics is the reference price**: AED 199 / 375 / 556 per month, billed annually. Inventory and table management start at 375. Loyalty and delivery-app support start at 556. [A]
3. **delEat is the closest thing to our concept already on sale.** It is Dubai-made, claims 48 modules including payroll/WPS and accounting, and costs AED 149 to 1,199 per outlet per month. Its own pages say it is browser-based, does not issue e-invoices yet, and has delivery integrations awaiting certification (its pages conflict on this). We found no independent reviews. [A for claims, C for status]
4. **Buying best-of-breed costs about AED 2,000+/month per outlet** before accounting, payroll and payment fees: Foodics Advanced 556 + Supy from ~918 + Eat App Core ~584 = ~AED 2,058. That is the bill "one system only" replaces. [INF, from sourced prices]
5. **The strongest open positions** are:
   - a full suite that also runs on a small local server;
   - real nightlife operations inside the POS;
   - aggregator payout reconciliation;
   - regulars intelligence that reaches the kitchen ticket;
   - UAE e-invoicing in time for the 2027 SME deadline;
   - published offline limits and dependable support.
6. **One planned feature needs care.** Deliveroo bans AI-generated menu photos and Talabat's UAE guidance rejects fully AI-generated ones. Generated dish images are usable on our own QR menu, but each image must carry a provenance flag so it is never pushed to those apps. [B]

---

## 2. POS and ERP suites

### 2.1 Price table

| Vendor | UAE price as published | ~AED/month | Basis | Grade | Source |
|---|---|---|---|---|---|
| **Foodics** | Starter AED 199, Basic AED 375, Advanced AED 556 per month, billed annually | 199 / 375 / 556 | Per branch | A | [foodics.com UAE pricing](https://www.foodics.com/foodics-pricing-uae/) |
| **Sapaad** | No AED price. UAE knowledge base: from USD 58.99/month plus add-ons. Another listing: Essentials USD 99 (2-year) or 129 (annual) | from ~217; ~364 to 474 | Per outlet | A / C | [Sapaad UAE KB](https://www.sapaad.com/ae-ar/knowledge-base/what-are-the-benefits-of-the-new-pricing/), [TechBloat](https://www.techbloat.com/software/sapaad/) |
| Sapaad, all features | ~AED 10,533/year | ~878 | Per outlet | C | [Reelo comparison](https://reelo.io/blog/best-pos-system-uae/) |
| **Restroworks (Posist)** | Not published, custom quote. An older blog says from ~AED 350/month | n/a | Outlets + modules | A / C | [Restroworks](https://www.restroworks.com/blog/best-restaurant-pos-software-in-dubai/), [Slantco](https://blog.slantco.com/which-billing-software-is-best-for-restaurants-in-uae/) |
| **Oracle MICROS Simphony** | No UAE price. Oracle's list is metered per revenue centre plus per transaction. Third parties report USD 10/revenue centre + USD 0.04 to 0.08/transaction, or "as little as USD 55/month" | n/a | Revenue centre + transactions | A (model), C (amounts) | [Oracle price list](https://www.oracle.com/industries/payg-services-price-list/), [POSUSA](https://www.posusa.com/oracle-micros-simphony-pos/) |
| **Lightspeed Restaurant** | No AED price. US page reported as USD 69 / 189 / 399 | 253 / 694 / 1,465 | Per location | C | [restauranttools.ai](https://restauranttools.ai/tools/lightspeed-u-series), [delEat comparison](https://deleat.io/vs-lightspeed) |
| **Syrve (ex-iiko)** | Start AED 250, Professional AED 350, Enterprise AED 450 per month; AED 2,500 / 3,500 / 4,500 per year | 250 / 350 / 450 | **Per POS terminal** | A | [syrve.com en-ae](https://www.syrve.com/en-ae/pricing) |
| **Petpooja** | From AED 1,500/year, quote on demo | from ~125 | Per outlet | A (B on re-check) | [petpooja.com/ae](https://www.petpooja.com/ae/poss), [Reelo](https://reelo.io/blog/best-pos-system-uae/) |
| **CompuCash** (UAE) | Lite AED 300, Standard AED 400, Premium AED 500; Lite AED 3,000/year | 300 / 400 / 500 | Per package | A | [compucash.ae](https://compucash.ae/pricing/) |
| **delEat** (UAE) | Tab AED 149, Shift 279, Command 499, Complete 1,199 (billed yearly). Monthly billing: 179 / 329 / 599 / 1,399 | 149 to 1,199 | Per outlet | A | [deleat.io/pricing](https://deleat.io/pricing) |
| **TajerGo** (UAE) | Free; Starter AED 99; Growth 299; Scale 899. Other pages on the same site say flat AED 499 | 0 to 899 | Per active branch | A, self-conflicting | [tajergo.ae](https://tajergo.ae/blog/restaurant-pos-pricing-uae/) |
| **Nymbl** (UAE) | AED 150 / 200 / 250 per month. Delivery, driver app and QR ordering reported at AED 50 each | 150 to 250+ | Per plan | B | [Reelo](https://reelo.io/blog/best-pos-system-uae/), [benymbl.co](https://www.benymbl.co/restaurant-pos-systems-uae) |
| **DineOpen** | AED 75 / 185 / 365 per month; other pages conflict | 75 to 365 | Per plan | A, self-conflicting | [dineopen.com](https://www.dineopen.com/pricing) |
| **DinePad** (UAE) | **One-time offline licence**: AED 1,200 / 2,000 / 3,200 normal price from 1 Jan 2027 (promo was 800 / 1,200 / 1,500). Cloud Connect AED 400/year | one-time | Per install | A | [dinepad.ae/pricing](https://www.dinepad.ae/pricing) |
| CloudHouse / BillingPOS / BuraqX | One-time licences of AED 1,250 / 3,499 / 999 | one-time | Per store | A | [CloudHouse](https://cloudhousetechnologies.com/products/restaurant-pos-software-dubai), [BillingPOS](https://billingpos.ae/restaurant-pos-system-dubai.html), [BuraqX](https://buraqx.com/pos) |
| **Loyverse** | Free core. Advanced inventory USD 25/store, employee management USD 5/employee (third-party figure) | 0 + ~92 | Per store | A / B | [loyverse.com](https://loyverse.com/advanced-inventory), [G2](https://www.g2.com/products/loyverse-free-pos/pricing) |
| **Odoo** | No AED price found. List: Standard ~USD 31.10, Custom ~USD 61 | 114 / 224 | **Per user** | A | [odoo.com/pricing](https://www.odoo.com/pricing) |
| **LS Central** | Quote via partner. Partner figures ~USD 102/POS/month + ~USD 120/head-office user; small UAE implementation AED 95k to 180k | ~375/POS | POS + user | C | [365 Vanguard](https://www.365vanguard.com/blog/ls-central-implementation-guide/), [Novasoft](https://novasoft.global/blog/business-central-pricing-uae-2026/) |
| **GoFrugal** | No UAE price found. Directories: from USD 7 per user or store per month | n/a | n/a | C | [Capterra UAE](https://www.capterra.ae/software/71693/gofrugal-pos-software) |
| **TMBill** | No UAE price published | n/a | n/a | B | [Reelo](https://reelo.io/blog/best-pos-system-uae/), [Menuthere](https://menuthere.com/en/alternatives/tmbill) |
| **Geidea** | UAE restaurant POS not published. KSA page: SAR 160 and 275/month | n/a | n/a | A (KSA only) | [geidea.net](https://geidea.net/merchants/en/restaurant-point-of-sale-pricing/), [raqma.ai](https://raqma.ai/en/business/payment-gateways/best/) |
| **iPOS** | Quote. 2-month trial, free set-up and training claimed | n/a | n/a | A | [ipossoft.com](https://ipossoft.com/blog/best-pos-software-uae/) |
| BIM POS | Starts at USD 29/month on directories; treated as quote-based in the UAE | ~107 | n/a | C | [Capterra UAE](https://www.capterra.ae/software/143097/bim-pos) |

**Total-cost benchmarks**

- One outlet with table management, stock, delivery and loyalty: about **AED 5,000 to 10,500/year**, hardware extra. [C, vendor blog: [Reelo](https://reelo.io/blog/best-pos-system-uae/)]
- Single-outlet hardware: AED 8,000 to 20,000. First year all-in: AED 11,000 to 35,000. [C: [CodingClave](https://codingclave.com/blog/restaurant-pos-software-dubai)]
- Lean Android cafe kit: tablet AED 500 to 1,200, printer 250 to 600, drawer 150 to 350. [C: [Slantco](https://blog.slantco.com/best-free-pos-software-for-cafes-in-dubai/)]

### 2.2 Vendor profiles

**Foodics** (KSA-born, GCC leader; cafes, QSR, casual dining, chains)
- *Covers*: POS, menu, customers and dashboards (Starter); inventory, tables, timed events, coupons, gift cards (Basic); loyalty, API, delivery apps and BI (Advanced). Web cashier, digital receipts and multi-brand cloud kitchen are extra. [A: [pricing](https://www.foodics.com/foodics-pricing-uae/)] Separate Foodics Accounting includes HR, payroll and end-of-service settings. [A: [help](https://help.foodics.com/hc/en-us/articles/17475430424476-HR-Payroll-in-Foodics-Accounting)] Course hold with timer. [A: [help](https://help.foodics.com/hc/en-us/articles/7285810201628-How-to-Hold-a-Course)]
- *Gaps*: the features most full-service venues need sit in tiers 2 and 3 or are separate products. We found no help article on card pre-auth tabs, minimum spend or guest lists, no WPS mention, and reservations go through a [SevenRooms app](https://help.foodics.com/hc/en-us/articles/12514240174236-Sevenrooms). [A for what exists, INF for gaps]
- *Hardware*: iPad-centred, plus its own cashier device. *Offline*: marketing says the cashier keeps working and syncs later ([source](https://www.foodics.com/cashier-system-restaurants-role-in-egypt-2/)). Help pages say the [main cashier must stay open for sub-cashiers to work](https://help.foodics.com/hc/en-us/articles/7042399876508-How-to-Connect-Sub-Cashier-App-with-Cashier-App), and [unsynced orders are lost if the app is deleted](https://help.foodics.com/hc/en-us/articles/7168561771164-Application-Troubleshooting-Guidance-for-Applications). [A] *On-premise*: none found.
- *Arabic*: yes [BK]. *UAE e-invoicing*: no Foodics UAE statement found. Third party [invoiceQ](https://invoiceq.com/en/faq/) lists a Foodics integration. [C]
- *Complaints*: Trustpilot **2.2/5 with 75% one-star**; support described as taking "7 days to come". Capterra 3.6/5 from 8 reviews, support 3.4, value 3.1. Recurring themes are price, bugs after updates, and integrations. [B: [Trustpilot](https://www.trustpilot.com/review/foodics.com), [Capterra](https://www.capterra.com/p/157590/Foodics/)] App Store 3.6 from 380 ratings (KSA), with complaints that mistaken items are recorded as voids. [B: [App Store](https://apps.apple.com/sa/app/foodics-5-cashier/id1516147723)]
- *Market signal*: in May 2026 it launched "Forward Together" in the UAE, with flexible payment terms, discounted packages for new customers, and free Foodics Online, kiosks and AI analytics for existing clients. Expect price fights. [B: [Zawya](https://www.zawya.com/en/press-release/companies-news/foodics-launches-forward-together-initiative-to-support-f-and-b-operators-amid-rising-industry-pressures-iaptykx7)]

**Sapaad** (delivery-heavy SMB and small chains)
- *Covers*: POS, CRM (free to 2,500 customers) and dashboards in the base plan. Inventory (from USD 39), Online (USD 49/outlet + USD 199 set-up/brand), Connect for aggregators (from USD 28.99), Loyalty and KDS are add-ons. Claims offline mode and no proprietary hardware. [A: [pricing](https://www.sapaad.com/us/pricing/), [Online](https://www.sapaad.com/knowledge-base/what-is-the-pricing-for-sapaadonline/), [Connect](https://www.sapaad.com/knowledge-base/what-is-the-price-of-sapaad-connect/)]
- *Gaps and complaints*: reviewers report thin inventory, **no supplier accounting**, no transfer of items to an empty table, no modifiers on combos, no advance payment on delivery orders, and cashiers with report access seeing a full year of data. Support is usually praised. [B: [Capterra](https://www.capterra.com/p/143844/Sapaad/reviews/), [G2](https://www.g2.com/products/sapaad/reviews)] Nothing found on UAE e-invoicing. On-premise: none found.

**Restroworks** (multi-location chains and franchises)
- *Covers*: POS, KDS, QR, ingredient-level inventory, delivery apps including Keeta, Arabic and English, VAT/TRN invoices, offline billing and KOT printing. [A/C: [Dubai guide](https://www.restroworks.com/blog/best-restaurant-pos-software-in-dubai/), [Reelo](https://reelo.io/blog/best-pos-system-uae/)]
- *Gaps*: price is opaque; on-premise option not found.
- *Complaints*: mostly positive (Capterra 4.9 from 692 reviews). Negatives are ticket times, report mismatches, slow month-end, edits limited to five days, and no quantity change after the KOT. [B: [Capterra](https://www.capterra.com/p/142877/Restroworks/)]

**Oracle MICROS Simphony** (hotels, large and international groups)
- *Covers*: the **best-documented offline design**. An on-property service (CAPS) queues postings during an outage, workstations replay automatically, and a backup CAPS can run on separate hardware. Some functions, such as deposits, need CAPS online. [A: [CAPS docs](https://docs.oracle.com/en/industries/food-beverage/simphony/simcg/c_caps.htm), [POS guide](https://docs.oracle.com/en/industries/food-beverage/simphony/19.7/sipou/F96892_05.pdf)]
- *Gaps*: cost, complexity, dependence on resellers.
- *Complaints*: tickets open for months, paid menu changes, lost checks between terminals. [B: [Capterra](https://www.capterra.com/p/202814/Oracle-MICROS-Simphony/reviews/), [HotelTechReport](https://hoteltechreport.com/compare/oracle-micros-pos-vs-touchbistro)]

**Lightspeed Restaurant** (fine dining and hotel outlets abroad)
- Lightspeed's own list of available countries, as extracted, **does not include the UAE** (undated page). A [Dubai reseller page](https://cloudscape.ae/solutions/uae-restaurant-cloud-pos-lightspeed/) exists but is old. Offline: orders still reach the kitchen and sync later. Arabic and UAE VAT support unconfirmed. Low direct threat. [C]

**Syrve / iiko** (table service, bars, cost-focused operators)
- *Covers*: POS, inventory, financial management, HR, aggregators, forecasting. Waiter app and dashboard from AED 50/month each. **BarControl pour monitoring AED 300/device/month**. [A: [compare](https://ae.syrve.com/compare), [BarControl](https://ae.syrve.com/barcontrol), [Waiter](https://ae.syrve.com/apps/syrve-waiter)] Offline up to 30 days claimed. [B: [iPOS](https://ipossoft.com/blog/best-pos-software-uae/)]
- *Gaps*: **per-till pricing** doubles cost for two tills; loyalty and 24/7 support cost extra on some plans. On-premise for the UAE not confirmed.
- *Complaints*: back office "like coding on Windows 95"; other reviewers praise support. Small and old sample. [C: [Trustpilot](https://www.trustpilot.com/review/syrve.com)]

**Petpooja** (value segment, South Asian cuisine, cloud kitchens)
- *Covers*: billing, tables, inventory, recipe costing and VAT invoices. Direct Talabat, Deliveroo, Careem and Noon links; Keeta is not in that list. English, Arabic, Hindi and Malayalam. KDS, scan-and-order and loyalty reported as add-ons. [A/B: [UAE page](https://www.petpooja.com/ae/poss), [iPOS](https://ipossoft.com/blog/best-pos-software-uae/)] Offline up to 5 days on main versions, not Lite. [C]
- *Complaints*: ratings are high (G2 4.7 from 292). Negatives are after-sales support, over-promised features and rush-hour sync lag. [B: [SoftwareSuggest](https://www.softwaresuggest.com/petpooja/reviews), [G2](https://www.g2.com/products/petpooja-poss/reviews)]

**CompuCash** (UAE local; restaurants, retail, food trucks, bars)
- *Covers*: POS, KDS, split billing, recipe and food cost, QR ordering, offline on iPad, Android and Windows. Aggregators come through Deliverect, Grubtech and UrbanPiper. CRM, loyalty, multi-branch and inventory from Standard. Hardware rental. 24/7 Dubai support. [A: [restaurant](https://compucash.ae/restaurant-pos-system/)]
- *Gaps*: its [nightclub page](https://compucash.ae/nightclub-and-bar-pos-system/) covers speed, zones, recipes and shared open invoices. We found **nothing on minimum spend, pre-auth, bottle service or guest list**. [A for page, INF for gap]

**delEat** (UAE local, closest rival to our concept)
- *Covers*: claims 48 live modules: till, KDS, floor (move and merge), split equally or by item, stock, recipes, menu engineering, allergens, payroll and WPS, accounting, supplier bills, AI invoice capture, gift cards, loyalty, WhatsApp, franchise tools and an AI-agent connection. [A: [features](https://deleat.io/product), [facts](https://deleat.io/facts)]
- *Add-on prices*: payroll/WPS +129, online and QR ordering +129, guests pack +249, back-office pack +249, inventory pro +129. All are included in Complete at 1,199. [A: [pricing](https://deleat.io/pricing)]
- *Gaps, by its own pages*: **e-invoicing "coming soon"** and no VAT return filing ([facts](https://deleat.io/facts)); runs in a browser with only a print agent installed locally, so **not self-hosted** ([terms](https://deleat.io/terms)); delivery apps through UrbanPiper, with pages conflicting on whether certification is finished ([comparison](https://deleat.io/vs-tajergo)). No extract mentioned pre-auth, minimum spend, happy hour, coursing or seat split.
- *Reviews*: none found.

**TajerGo** (UAE local, entry level): recipes and stock even on the free plan; KDS from Starter; QR ordering from Growth; Arabic and RTL "foundations"; **delivery integrations "coming soon"**. [A: [home](https://tajergo.ae/)] Offline: a competitor says cash and wallets queue but cards do not. [C]

**Odoo** (generic ERP with restaurant POS): strongest on accounting, HR and purchasing, and **can be self-hosted**. UAE localisation covers VAT, tax versus simplified invoices and Arabic receipts ([iPOS summary](https://ipossoft.com/blog/best-pos-software-uae/)). E-invoicing through ClearTax ([Odoo forum](https://www.odoo.com/forum/help-1/uae-e-invoicing-with-fta-integration-295655)). Delivery through [UrbanPiper](https://www.urbanpiper.com/blog/how-to-set-up-odoo-delivery-integrations-with-urbanpiper-a-step-by-step-guide). Weak points: per-user pricing and partner-led set-up. [A/INF]

**Loyverse** (micro cafes, kiosks): free POS, KDS, customer display, loyalty and multi-store; paid purchase orders, suppliers, production and counts ([site](https://loyverse.com/en-us/restaurants-pos)). Offline excludes integrated cards and refunds, and the TRN goes in receipt header text rather than its own field ([iPOS](https://ipossoft.com/blog/best-pos-software-uae/)). [A/B]

**LS Central** (hotel and retail groups on Microsoft ERP): documented [on-premise, hybrid and offline POS](https://help.lscentral.lsretail.com/Content/Implementation-Guide/Offline-POS/Offline-POS.htm), KDS, recipes and full ERP. Implementation cost rules out small operators. [A/C]

**GoFrugal, TMBill**: GoFrugal is listed for both on-premise and cloud. TMBill covers billing, KDS, stock, QR, kiosks and offline billing, and is reported to connect to UAE delivery apps. Neither publishes a UAE price. TMBill reviews include vendor non-response. [C: [SoftwareSuggest](https://www.softwaresuggest.com/gofrugal-restaurant-pos), [Reelo](https://reelo.io/blog/best-pos-system-uae/)]

---

## 3. Specialists

### 3.1 QR ordering and pay-at-table

| Vendor | What it does | Does not do | UAE price | Notes |
|---|---|---|---|---|
| **Qlub** | QR pay, split equally/by item/custom, tips, integrated terminal; [Foodics integration](https://www.foodics.com/press/foodics-partners-with-qlub-to-bring-fastest-table-self-checkout-experience-to-its-dine-in-restaurants/) | No POS product found | Merchant rate not published ([Menuthere](https://menuthere.com/alternatives/qlub)) | App-store reviewers complain of a **service fee at checkout** and trial charges; Google Play ~3.3. One blog says diners pay no fee, so sources conflict. ([Play](https://play.google.com/store/apps/details?id=org.qlub.plus&hl=en_GB), [blog](https://www.angelindubai.com/post/pay-at-table-qr-app-dubai-restaurants-qlub)) |
| **TABZ Zero** | Free POS, menu and QR; 0% on QR payments for eligible venues | Hardware; full back office not evidenced | AED 0. An older page says 1.5% | States UAE pay-at-table rates of ~2.2 to 3.4% ([source](https://tabz.ae/alternatives/tabz-vs-qlub/)). How it makes money was not stated. |
| **ChatFood** (Deliverect, since May 2023) | Social ordering, dine-in Order & Pay | POS, back office | Not published | [Wamda](https://www.wamda.com/2023/05/belgium-deliverect-acquires-uae-chatfood) |
| **FineDine** | QR menu, order and pay, feedback | POS back office | Regular AED 106 / 253 / 495 per month, annual billing [C] | [playatyourtable](https://playatyourtable.com/uae/best/qr-code-menu-apps) |
| **Blink** | Branded web and app ordering, light POS | ERP | ~USD 50 or 100/branch/month + a per-order fee of unstated size [C] | [Menuthere](https://menuthere.com/en/best-online-ordering-systems/uae) |
| **ordable** | Online ordering and POS plans | ERP | AED 3,000 or 5,000/year, no commission [A] | [ordable UAE](https://www.itsordable.com/en/uae/pricing) |
| **Zyda** | Online ordering and marketing | POS, ERP | USD 85/month annual, reported [C] | [Menuthere](https://menuthere.com/en/best-online-ordering-systems/uae) |

### 3.2 Inventory and costing

| Vendor | Price | Strength | Gap |
|---|---|---|---|
| **Supy** (Dubai) | From **USD 250/month** (~AED 918), unlimited users [A, page ~17 months old: [pricing](https://supy.io/supy-pricing)] | Procurement, recipes, multi-site, accounting sync | No POS, CRM or accounting. G2 users cite slow uploads at peak and limited report customisation ([G2](https://www.g2.com/products/supy/reviews)) |
| **MarketMan** | USD 249 / 299 / from 449 per location/month after an Aug 2026 rise [B: [DishCost](http://dishcost.com/blog/dishcost-vs-marketman), [Jelly](https://blog.getjelly.co.uk/marketman-pricing-simpler-tools/)] | Ordering, invoice scan | 12-month contract, no POS, US-centred |
| **Apicbase** | Quote only; ~EUR 249/month reported [C: [GetApp](https://www.getapp.com/retail-consumer-services-software/a/apicbase-food-management/)] | Recipe engineering, central kitchens | Aimed at multi-site groups |
| AKLI (UAE) | AED 293/branch/month [A: [AKLI](https://akli.io/compare/supy)] | Food cost for SMB | New, no reviews found |

### 3.3 Reservations, CRM, loyalty and nightlife

| Vendor | Price | Covers | Gap |
|---|---|---|---|
| **SevenRooms** | Quote only. Third parties say ~USD 499/venue/month, range 300 to 700+, WhatsApp ~USD 100 extra [C: [reserving.ai](https://reserving.ai/blog/sevenrooms-pricing), [Gappsy](https://www.gappsy.com/tools/sevenrooms/)] | Guest CRM, marketing automation, [nightclub and bottle-service tooling](https://sevenrooms.com/nightclubs-bars/) | No POS. [Owned by DoorDash since June 2025](https://about.doordash.com/en-us/news/doordash-completes-acquisition-of-sevenrooms), which also [bought Deliveroo](https://www.delivup.io/blog/deliveroo-uae-doordash-restaurants/) |
| **Eat App** (UAE) | Free to 100 covers; Lite USD 69, Core 159, Pro 299 (annual) [A: [Eat App](https://restaurant.eatapp.co/blog/10-best-restaurant-crm-systems-compared)] | Reservations, CRM, WhatsApp | G2 cons: limited POS integration, messaging costs ([G2](https://www.g2.com/products/eat-app-eat-app/reviews)) |
| **Servme** (UAE) | USD 129 / 199 / 299 per month [A: [Servme](https://servmeco.com/landing-page-uae/)] | Reservations, deposits, CRM | 1% on deposits on Starter; **POS integration only on the top tier** |
| **TableCheck** | No UAE price; listings conflict | [Deposits, holds, tiered cancellation fees](https://www.tablecheck.com/en/join/solutions/payments/) | No POS |
| **UrVenue** | Quote [B] | 3D table maps, demand pricing for large clubs and pools | No POS |
| **TablelistPro / Mr Black / ClubTech** | USD 299 / 300 to 500 / 99 to 499 per month [B: [Ticket Fairy](https://www.ticketfairy.com/compare/ticketing/best-nightclub-table-and-guest-list-software), [VenueStack](https://www.venuestack.io/compare/best-nightclub-software)] | VIP tables, guest lists, promoters | Separate from POS, stock and accounts |
| **Reelo** | Growth ~AED 735/outlet/month [A: [Reelo UAE guide](https://reelo.io/blog/restaurant-loyalty-program-uae/)] | Loyalty and win-back on top of Foodics or Sapaad | Another subscription |

### 3.4 Aggregator middleware

| Vendor | Price | UAE coverage |
|---|---|---|
| **Deliverect** | No UAE price. Reported from USD 119/month for 3+ locations [C: [CodingClave](https://codingclave.com/blog/restaurant-pos-software-dubai)]. Plans start at 350 orders/month [A: [pricing](https://www.deliverect.com/en/pricing)] | Has a [Middle East Keeta page](https://www.deliverect.com/en-ae/integrations/keeta) and [Careem](https://www.deliverect.com/en/integrations/careem) |
| **Grubtech** (Dubai) | Not published. USD 60/location in 2021; USD 64 on a directory [C: [MENAbytes](https://www.menabytes.com/grubtech-pre-series-a/), [SourceForge](https://sourceforge.net/software/product/Grubtech/integrations/)] | [Direct noon integration](https://grubtech.com/en/integrations/noon/); Keeta not found in extracts |
| **UrbanPiper** | Not published. ~USD 69/brand outlet reported ~2022 [C: [YourStory](https://yourstory.com/ys-gulf/sequoia-backed-urbanpiper-set-sights-middle-east-uae)] | [Talabat, Deliveroo, Careem, noon](https://www.urbanpiper.com/en-ae); Keeta listed, UAE status unclear |

---

## 4. UAE delivery aggregators: integration access and commission

None publishes a UAE commission rate card. Treat every percentage as reported, not official.

| Platform | Integration route | Reported commission |
|---|---|---|
| **Talabat** | Official [POS integration programme](https://integration.talabat.com/en/documentation/). Needs an NDA, a Talabat contact's approval and a PGP key for credentials. Building a plugin is described as suitable only for POS companies. Restaurants onboard in 1 to 2 weeks if their POS is already integrated. [A] | 15 to 30% typical. A Dubai group deal was reported at 5.3% + AED 8.40/order ([Praxis benchmarks](https://praxismodel.io/answers/gcc-restaurant-benchmarks-2026), [Praxis ROI](https://praxismodel.io/answers/restaurant-roi-payback-dubai-gulf)) |
| **Deliveroo** (DoorDash) | Public [developer portal](https://developers.deliveroo.com/) with Order, Menu and Site APIs; items map by PLU. [A] | 25 to 35% ([Horex](https://horex.ae/blog/delivery-platform-commission-rates-uae/)) |
| **Careem** | [POS API docs](https://docs.careemnow.com/) moved to a Developer Hub inside the Partner Portal. [A] One blog says Careem left UAE delivery in 2025, but 2026 guides and its own [partner FAQ](https://www.careem.com/en-ae/food-partner-faqs/) show it active. | Not published |
| **noon Food** | No public API docs found. Foodics has a [native connector](https://help.foodics.com/hc/en-us/articles/10913383429148-Noon-Food) where noon operations registers each outlet; Grubtech and UrbanPiper also connect. | ~23% effective ([Horex](https://horex.ae/blog/delivery-platform-commission-rates-uae/)); 10% in year one rising to 20% for eligible Emirati-owned SMEs ([Arabian Business](https://www.arabianbusiness.com/business/tourism-hospitality/dubai-sme-noon-food-partner-to-support-emirati-owned-fb-businesses)) |
| **Keeta** (Meituan) | Public [API docs](https://api-docs.mykeeta.com/apis/standard/menu): menu, store, [authorisation](https://api-docs.mykeeta.com/apis/standard/docs/author) with 90-day tokens and signed requests. UAE-specific onboarding terms not found. [A] | Not disclosed ([Menuthere](https://menuthere.com/en/delivery-app-commission/keeta-uae)) |
| **Smiles (e&)** | No public docs found. Appears in [UrbanPiper's guide](https://help.urbanpiper.com/pos-integrations/foodics/integrate-your-foodics-account-with-urbanpiper). | Not found |

**One real data point** [C, agency blog, one restaurant group, three Dubai sites, October 2026 invoices, VAT included]: Keeta ~27%, noon ~28%, Talabat ~31%, Careem ~32%, Deliveroo ~35%. On several apps, **commission was charged on the menu price before the customer discount**. ([Delivup](https://www.delivup.io/blog/which-delivery-apps-uae-restaurant/))

**Recommendation** [INF]: launch through one middleware partner for speed. Apply to Talabat, Deliveroo, Careem and Keeta directly in parallel, since each needs approval we do not control. Keep one internal order format so a connector can be swapped. Budget for the wait: certification is a calendar risk, not a coding risk.

---

## 5. Comparison matrix (modules x competitors)

Legend: **Y** = claimed or documented in this research. **P** = partial, add-on, higher tier or through a partner. **N** = evidence it is not offered today. **?** = nothing found. A trailing `*` = analyst background knowledge, not checked in this session.

### 5.1 Suites

| Module | Foodics | Sapaad | Restroworks | Simphony | Syrve | Petpooja | CompuCash | delEat | TajerGo | Odoo | Loyverse | LS Central | **Ours (target)** |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Counter / quick POS | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | **Y** |
| Tables and floor plan | P | Y* | Y* | Y* | Y* | Y | Y | Y | ? | Y* | P | Y | **Y** |
| Coursing / hold and fire | Y | ? | ? | Y* | ? | ? | ? | ? | ? | P* | ? | Y* | **Y** |
| Split bills | Y | ? | ? | Y* | ? | ? | Y | Y | ? | Y* | Y | Y* | **Y** (seat too) |
| Kitchen display | P | P | Y | Y* | Y | P | Y | P | P | Y* | Y | Y | **Y** |
| Offline trading | Y | Y | Y | Y | Y | P | Y | Y | P | P* | P | Y | **Y** |
| Self-hosted option | N* | N* | ? | P | ? | ? | ? | N | ? | Y | N* | Y | **Y** |
| QR table ordering | P | P* | Y | P* | ? | P | Y | P | P | Y* | ? | ? | **Y** |
| QR pay at table | P | ? | ? | ? | ? | ? | ? | ? | ? | P* | ? | ? | **Y** |
| Delivery apps | P | P | Y | P* | Y | Y | P | P | N | P | P* | ? | **Y** |
| Own online ordering | P | P | Y* | P* | ? | P* | ? | P | ? | Y* | ? | P* | **Y** |
| Reservations | P | ? | ? | ? | ? | Y | ? | ? | ? | P* | ? | P* | **Y** |
| CRM and loyalty | P | P | Y* | P* | P | P | P | P | ? | Y* | Y | Y* | **Y** |
| Gift cards | P | ? | ? | P* | ? | ? | ? | P | ? | Y* | ? | Y* | **Y** |
| Inventory | P | P | Y | P* | Y | Y | P | P | Y | Y* | P | Y | **Y** |
| Recipe costing | P | P* | Y | P* | Y | Y | Y | P | Y | P* | P | Y | **Y** |
| Purchasing and supplier bills | P* | P | Y* | P* | Y | P* | ? | P | ? | Y | P | Y | **Y** |
| Central kitchen / transfers | P* | Y | Y* | ? | Y* | P* | ? | P | ? | Y* | P | Y* | **Y** |
| Full accounting | P | ? | ? | ? | P | ? | ? | P | ? | Y | N* | Y | **Y** |
| Payroll / HR | P | ? | ? | ? | P | ? | ? | P | ? | P | P | P* | **Y** (WPS) |
| Nightlife: min spend, guest list, pre-auth | ? | ? | ? | ? | P (pour control) | ? | P (tabs only) | ? | ? | N* | ? | ? | **Y** |
| Aggregator payout reconciliation | ? | ? | ? | ? | ? | ? | ? | P | ? | ? | N* | ? | **Y** |
| Food-safety logs | ? | ? | ? | ? | ? | ? | ? | P | ? | P* | N* | ? | **Y** |
| Arabic interface | Y* | ? | Y | ? | ? | Y | ? | Y | P | Y | ? | Y* | **Y** |
| UAE VAT receipts | Y* | ? | Y | ? | ? | Y | Y | Y | Y | Y | P | Y* | **Y** |
| UAE e-invoicing | ? | ? | ? | ? | ? | ? | ? | N (soon) | ? | P | ? | ? | **Y** (via ASP) |
| Public AED price | Y | N | N | N | Y | Y | Y | Y | Y | N | N | N | **Y** |

### 5.2 Specialists

| Module | Qlub | Deliverect / ChatFood | Grubtech | Supy | MarketMan | SevenRooms | Eat App | Servme | UrVenue / Tablelist | Reelo |
|---|---|---|---|---|---|---|---|---|---|---|
| POS | N | N | P* | N | N | N | N | N | N | N |
| QR order / pay | Y (pay) | Y | P | N | N | N | P (pay) | N | N | N |
| Delivery apps | N | Y | Y | N | N | N | N | N | N | N |
| Inventory and costing | N | N | N* | Y | Y | N | N | N | N | N |
| Reservations | N | N | N | N | N | Y | Y | Y | Y | N |
| Guest CRM / marketing | P (qlub+) | P | N* | N | N | Y | Y | Y | P | Y |
| VIP tables and guest list | N | N | N | N | N | Y | ? | ? | Y | N |
| Accounting / payroll | N | N | N | N | N | N | N | N | N | N |

Treat "N" in 5.2 as product-scope knowledge [BK] unless a source in section 3 says so.

---

## 6. Gaps we can win on

| # | Gap | Evidence | How we win | Confidence |
|---|---|---|---|---|
| 1 | **One bill instead of four or five** | Foodics Advanced + Supy + Eat App Core is ~AED 2,058/month; with Servme Essential it is ~2,205. Accounting, payroll and QR fees are on top. Even delEat reaches "everything" only at AED 1,199. | Put recipe costing, CRM, reservations, QR and KDS in the main plan. | High on prices, INF on demand |
| 2 | **Full suite on a small local server** | Foodics and delEat showed no self-hosted option. What exists is enterprise (Simphony, LS Central), generic ERP (Odoo) or basic one-time licences (DinePad and similar). | Same product as one installer on a mini-PC, with optional encrypted cloud backup and remote owner app. | Medium: "not found" is not proof |
| 3 | **Nightlife inside the POS** | No suite extract mentioned minimum-spend tracking, pre-auth tabs and guest lists together. Clubs add a USD 300 to 500 tool. | Table minimum meter on the live bill, bottle packages that deplete stock, door list, promoter commission, card pre-auth. | Medium-high |
| 4 | **Aggregator payout reconciliation** | Commission is charged on pre-discount price on several apps; platforms net it off before paying. delEat's payout matching awaits certification. Tools like [ReconcileOS](https://reconcileos.com/use-case/restaurant-reconciliation-uae) exist separately. | Import statements, match by order, flag over-charged commission, unpaid orders and wrongly funded promos, post net to the ledger. Works from files, so it does not wait for API approval. | High |
| 5 | **Regulars that staff can act on** | Loyalty is top tier at Foodics, a separate ~AED 735 at Reelo, and a quote at SevenRooms. | Link profile to seat. Print allergy on the KOT/KDS, offer "usual order", show average monthly spend, and alert when a regular breaks their own visit pattern. | High on need, INF on advantage |
| 6 | **UAE e-invoicing in time** | Businesses under AED 50m must appoint a provider by **31 March 2027** and go live by **1 July 2027**; above AED 50m, 1 January 2027 ([MoF](https://mof.gov.ae/en/news/ministry-of-finance-announces-targeted-amendments-to-einvoicing-system-decisions/), [KPMG](https://kpmg.com/us/en/taxnewsflash/news/2026/07/tnf-uae-phased-implementation-of-e-invoicing-beginning-january-1-2027.html)). B2C is reported as excluded for now ([Andersen](https://ae.andersen.com/insights/tax-updates/uae-e-invoicing-ministerial-decisions)), but corporate and catering invoices and supplier bills are affected. delEat: not yet. Foodics: nothing found. | Ship B2B e-invoicing through an accredited provider for both sales and purchases. Supplier e-invoices can then feed stock and costing automatically. | High on dates |
| 7 | **Honest offline** | Limits vary and are often buried: 30 days (Syrve), 5 days and not on Lite (Petpooja), no cards or refunds (Loyverse), dependency on one main cashier (Foodics). | Publish a table of what works offline. No single till should be a point of failure. | High |
| 8 | **Support** | Foodics Trustpilot 2.2; Simphony tickets open for months; support is the top negative for Petpooja and Restroworks. | Published response times, UAE-hours WhatsApp and phone support, remote diagnostics, spare-hardware swap. | High |
| 9 | **Supplier price intelligence** | Sapaad reviewers want purchases by item and supplier accounting. Supy starts at ~AED 918. | Cost from last bill or average of last N bills (the owner chooses), price-rise alerts, and a live margin effect per dish. | Medium-high |
| 10 | **Pricing that does not punish growth** | Syrve charges per till, Odoo per user, several vendors per add-on. | Per branch, unlimited tills, users and orders. Price on the website. | High |
| 11 | **Food-safety logs tied to batches** | Dubai operators record food-safety checks in Foodwatch. We found **no POS with a verified Foodwatch integration**, and sources conflict on current platforms. | Temperature and cleaning logs, batch and expiry labels, inspection pack export. Do not claim a Foodwatch API until confirmed with Dubai Municipality. | Medium |
| 12 | **Migration** | Foodics documents [bulk export of items](https://help.foodics.com/hc/en-us/articles/4406740280082-Exporting-and-Updating-Items-in-bulk), so leaving is feasible. | Import wizards for Foodics, Sapaad, Loyverse and Excel, plus menu-from-photo or PDF. | Medium |

**Threats to respect**

- **delEat** already covers much of the list at AED 149 to 1,199. Our difference must be self-hosting, nightlife, e-invoicing and proven reliability, not module count.
- **Price floor**: TABZ Zero (free POS, 0% QR), TajerGo Free, DineOpen AED 75, Petpooja ~AED 125, and Foodics giving away kiosks and online ordering to existing clients.
- **Certification risk**: aggregators, the e-invoicing provider and payment acquirers all need third-party approval.
- **Breadth risk** [INF]: reviews punish weak support and bugs more than missing modules. A narrow product that never fails at 9 pm on a Friday beats a wide one that does.

**AI dish images: rule to build in**

- Deliveroo prohibits AI-generated images ([Menuphotoai](https://www.menuphotoai.com/guides/deliveroo-photography), [FoodShot](https://foodshot.ai/blog/ai-food-photos-delivery-apps)). Talabat's UAE guidance, as quoted in the press, does not accept fully AI-generated images but allows AI to improve the vendor's own photo ([Caterer Middle East](https://www.caterermiddleeast.com/food-beverage/ai-can-make-the-picture-can-your-kitchen-make-the-food)).
- So tag each image as *own photo*, *enhanced own photo*, *licensed stock* or *AI illustration*. Block the last from aggregator sync, and show "illustrative image" on the QR menu. [INF]

---

## 7. Master feature checklist

Tags: **[M]** Must, table stakes. **[S]** Should, expected by mid-market or needed soon after launch. **[D]** Differentiator. **(!)** = easy to forget. Tags are our judgement [INF], informed by the vendor pages above. Items that depend on UAE law are product hooks only; confirm the rule in the compliance research before building.

### 7.1 POS and order taking
- [M] Order types: dine-in, takeaway, delivery, drive-thru or curbside, pre-order
- [M] Fast product grid, search, favourites, barcode scan
- [M] Modifiers: forced, optional, minimum/maximum, priced, nested; "no / extra / on the side"
- [M] Free-text kitchen notes, with allergy as a separate flag (!)
- [M] Combos and set menus with choices, upcharges and modifiers inside the combo (!)
- [M] Open-price items and sale by weight
- [M] Hold, park and recall orders; reorder last order
- [M] Item 86 (sold out) from till or kitchen, syncing at once to QR, web and delivery apps (!)
- [M] Countdown stock, such as "6 portions left" (!)
- [M] Correct a mistyped item before it is sent without logging a void (!)
- [M] Future orders with deposit and kitchen release time (!)
- [S] Order-level guest count and source tracking (!)
- [S] Training mode that never touches real sales (!)
- [S] Fast user switch by PIN, card or fingerprint on a shared till
- [S] Upsell prompts
- [S] Repeat round for a table or tab (!)
- [D] Voice or natural-language order entry

### 7.2 Tables and floor service
- [M] Floor-plan editor with multiple rooms, terraces, bar and VIP areas
- [M] Live table states: free, seated, ordered, mains out, bill requested, paid, needs cleaning
- [M] Seat numbers on every item (!)
- [M] Coursing: assign courses, hold, fire, auto-fire by timer, "rush", "fire all"
- [M] Transfer table, items, seat or server; merge and unmerge tables (!)
- [M] Move items to a new, empty table (!)
- [M] Table lock, so two waiters cannot overwrite each other (!)
- [M] Handheld waiter app on phone or tablet
- [S] Sections and waiter assignment; cover counts and turn times
- [S] Call-waiter and request-bill alerts to handhelds
- [S] Service charge rules per area or party size (!)
- [S] Table time limits (!)
- [D] Pace alerts when a table is waiting too long

### 7.3 Bills, payments and tips
- [M] Split by seat, item, equal share, amount or percentage; share one item between guests (!)
- [M] Multiple tenders on one bill; partial payments
- [M] Cash, card, Apple Pay, Google Pay, Samsung Pay; integrated terminal that receives the amount (!)
- [M] Refunds: full, partial, by item, back to the original method
- [M] Re-open a closed bill under permission with an audit trail (!)
- [M] Pro-forma bill separate from tax invoice; reprints marked "copy" (!)
- [M] Tips: on card, on cash, adjust after authorisation (!)
- [M] Convert to full tax invoice with customer name and TRN, including after payment (!)
- [M] Cash rounding rule for small coins (!)
- [S] Tip pooling and distribution by role or hours (!)
- [S] House accounts, corporate credit, staff meals, owner account, room charge (!)
- [S] Deposits and prepayments shown as a liability until redeemed (!)
- [S] Payment links by WhatsApp; Aani instant payment; buy-now-pay-later
- [S] Multi-currency cash acceptance
- [S] Chargeback log with evidence (!)
- [D] Acquirer choice: the restaurant's own bank, no forced processor

### 7.4 Menu, pricing and images
- [M] Categories, sizes, variants, modifier groups, availability by day and time
- [M] Arabic and English names, descriptions, receipts and kitchen tickets
- [M] Price lists per channel, branch, area and customer group
- [M] Happy-hour and timed price rules, with a clear cut-off for orders already open (!)
- [M] Allergen, dietary, halal, alcohol and pork flags; calories
- [M] Scheduled menu changes and bulk edits (!)
- [M] Own photo upload with auto-crop for each channel
- [S] Seasonal menus: Ramadan iftar and suhoor, brunch packages, buffet per head, children's price (!)
- [S] Draft, preview, approve and publish; version history with rollback (!)
- [S] Promotions: buy-X-get-Y, coupons, bundles, caps, stacking rules (!)
- [S] Image library with provenance tags
- [D] AI illustration for well-known dishes, blocked from apps that ban it
- [D] Menu import from photo, PDF or spreadsheet
- [D] AI translation with human approval, adding Hindi, Urdu, Russian and Chinese

### 7.5 Controls, approvals and cash
- [M] Role permissions down to single actions and amounts
- [M] Void, discount, comp, refund and price-override approval by PIN, card or remote push (!)
- [M] Mandatory reasons; void separated from waste (item made or not made) (!)
- [M] Shift open and close, float, paid-in, paid-out, safe drop
- [M] **Blind cash close**: cashier counts before seeing the expected figure (!)
- [M] X and Z reports; business day that ends after midnight (!)
- [M] No-sale drawer opening log (!)
- [M] Immutable audit log
- [S] Bank-deposit tracking and petty cash
- [S] Report access limited by date range and branch (!)
- [D] Fraud signals: voids after the bill is printed, repeated reprints, discount clusters

### 7.6 Kitchen and bar production
- [M] KDS with stations, bump, recall, timers and colour ageing
- [M] Printer routing by item, category, area and order type; one item to several printers (!)
- [M] Backup printer and failed-print alert (!)
- [M] Expeditor (pass) screen with all-day counts (!)
- [M] Modifier and cancellation tickets, clearly marked (!)
- [M] Mixed printer and KDS set-ups; Arabic item names on both (!)
- [S] Order-ready screen for customers and pick-up shelf view
- [S] Prep-time targets, throttling when the kitchen is overloaded (!)
- [S] Recipe and plating card on the KDS
- [S] Sync cooking so dishes with different times finish together
- [S] Packaging check and bag label for delivery (!)
- [D] Allergy tickets that need an explicit chef acknowledgement

### 7.7 QR ordering and payment at the table
- [M] Unique QR per table, seat, room or sunbed; printable branded table cards
- [M] **Signed or rotating table token**, so a photographed code cannot be used from home (!)
- [M] View only, order only, pay only or order-and-pay, chosen per area
- [M] No app install; works on old phones; Arabic right-to-left
- [M] Orders join the same table bill as waiter orders (!)
- [M] Split, tip and pay from the phone; itemised receipt by email or WhatsApp
- [M] Waiter confirmation option for first orders or alcohol (!)
- [M] No hidden diner fee; any charge is shown before payment (!)
- [S] Table group ordering with names; call waiter; feedback before public review
- [S] Code still works after a table is renamed or moved (!)
- [S] Guest recognition by phone code with saved allergies and favourites
- [S] Takeaway and pick-up QR
- [D] QR keeps working on venue Wi-Fi when the internet is down

### 7.8 Own online ordering, kiosk and phone
- [M] Branded web ordering on the restaurant's own domain: pick-up, delivery, scheduled
- [M] Delivery zones by map, minimum order, fees, lead time
- [S] WhatsApp ordering; Instagram and Google links
- [S] Call-centre screen with caller ID, address history and branch routing (!)
- [S] Self-order kiosk with accessible height and language choice
- [S] Pause or slow orders per channel (!)
- [S] Branded app
- [D] Direct-order conversion tools: bag inserts and next-order offers

### 7.9 Delivery aggregators
- [M] Orders from Talabat, Deliveroo, Careem, noon, Keeta and Smiles into one queue, KDS and stock
- [M] Menu, price, photo and availability push; branch open, close and busy
- [M] Auto-accept with limits, loud alert and missed-order escalation (!)
- [M] Per-platform price mark-up and item mapping report (!)
- [S] **Payout reconciliation**: commission, base, promo funding, refunds, VAT, net to bank (!)
- [S] Missing-item and dispute log with photo evidence (!)
- [S] Profit per platform after commission, packaging and ads
- [S] Manual entry fallback when an integration fails (!)
- [D] Commission audit against the signed contract rate

### 7.10 Own delivery and drivers
- [S] Driver app, assignment, batching, status, proof of delivery
- [S] Cash-on-delivery float and settlement per driver (!)
- [S] Live tracking link; zones; driver pay per trip or hour
- [S] Third-party courier dispatch
- [S] Vehicle, licence and permit expiry tracking (!)

### 7.11 Reservations, waitlist and events
- [M] Booking diary linked to the floor plan; phone, walk-in and web widget
- [M] Confirmations and reminders by WhatsApp and SMS
- [M] Waitlist with quoted time
- [S] Deposits, card hold, no-show and late-cancellation fees (!)
- [S] Table combinations, turn-time rules, pacing per 15 minutes (!)
- [S] Reserve with Google and other booking channels
- [S] Private events: enquiry, quotation, deposit, function sheet, final invoice (!)
- [S] Special-occasion notes passed to the service team
- [D] Booking value forecast feeding prep and rota

### 7.12 Guests, regulars, loyalty and marketing
- [M] Guest profile by phone number with history, notes, allergies, likes and dislikes
- [M] Attach a guest to a seat or tab in two taps, by phone number, regular number or QR (!)
- [M] Allergy and preference carried to waiter screen and kitchen ticket (!)
- [M] Marketing consent, opt-out, data export and deletion (!)
- [S] Average monthly spend, visit rhythm, favourite items, last visit
- [S] **Lapse alert** based on each guest's own pattern, with a suggested action
- [S] Points, stamps, tiers, cashback, birthday rewards; earn and burn offline (!)
- [S] Gift cards and store credit, sold, redeemed, expired and booked as a liability (!)
- [S] Segments and campaigns on WhatsApp, SMS and email with sales attribution
- [S] Merge duplicate guests; shared profiles across branches (!)
- [S] Blocked or do-not-serve list with reason and access control (!)
- [S] Review and complaint inbox with recovery offers
- [S] Prepaid passes and subscriptions, such as coffee plans
- [D] "Make it my usual" one-tap order, pre-set exclusions applied automatically

### 7.13 Bars, lounges and nightclubs
- [M] Open tab by name, card or table; move tab from bar to table (!)
- [M] Card pre-authorisation with top-up, and walk-out recovery (!)
- [M] Happy hour, ladies' night and event pricing
- [M] Spirits by measure, bottle, glass, jug; cocktails as recipes
- [M] Fast bar mode: two-tap drinks, repeat round, low-light screen (!)
- [S] **Minimum spend** per table or person with live "remaining" meter and shortfall rule (!)
- [S] Bottle service: packages, mixers, premium mark-up, bottle presentation, leftover bottle storage for the guest (!)
- [S] Cover charge, entry tickets, redeemable entry credit, wristbands, re-entry (!)
- [S] Guest list with host or promoter, cut-off times, plus-ones, door check-in, live headcount against capacity (!)
- [S] Promoter and host commission (!)
- [S] VIP table map with dynamic price by night and event
- [S] Drink tokens and comp drinks with per-manager limits (!)
- [S] Age-check prompt and refusal log (!)
- [S] Pour variance: measured stock against recipe use
- [S] Shisha: flavours, coal service, session time, rental deposit (!)
- [S] Cloakroom tickets; lost property
- [D] DJ and event profit: takings against fee and promotion cost
- [D] One live view of spend against minimum for the whole floor

### 7.14 Inventory
- [M] Ingredients with purchase, stock and recipe units, plus conversions (case to kg to g) (!)
- [M] Automatic depletion on sale, including modifiers and packaging (!)
- [M] Low-stock thresholds with push, email or WhatsApp alert, and suggested order
- [M] Multiple stores per branch: main store, kitchen, bar, freezer
- [M] Full and partial stock counts on a phone, including blind counts (!)
- [M] Waste log with reason, photo and value
- [M] Actual against theoretical variance
- [S] Batch and expiry tracking, first-expiry-first-out, label printing (!)
- [S] Weighing-scale link and scale barcodes that embed weight or price (!)
- [S] Counting open bottles by weight or tenths (!)
- [S] Negative-stock policy and back-dated recalculation (!)
- [S] Transfers between stores and branches with dispatch and receipt
- [S] Returnables: kegs, crates, gas cylinders (!)
- [S] Non-food stock: cleaning items, uniforms, smallware breakage (!)
- [D] Reorder forecast by weekday, season, booking and event

### 7.15 Recipes, costing and menu engineering
- [M] Recipes by weight with cost per portion and margin
- [M] Sub-recipes: batches, sauces, dough, pre-mixes (!)
- [M] **Yield and trim loss**: whole fish to fillet, raw to cooked weight (!)
- [M] Cost method choice: last bill, average of last N bills (default 3), or moving weighted average
- [M] Recipe versions with effective dates, so past margins stay correct (!)
- [S] Packaging, garnish and staff-meal cost (!)
- [S] Cost by channel: dine-in, takeaway, each delivery app after commission
- [S] Menu engineering matrix by popularity and margin
- [S] Price-rise alert with the dishes affected and a suggested new price
- [S] Substitute ingredients (!)
- [S] Allergen roll-up from ingredients to dish
- [S] Recipe book with photos and method, locked by permission
- [D] "What if" simulator: supplier price, portion size or menu price change

### 7.16 Purchasing and suppliers
- [M] Supplier record: TRN, licence, contacts, terms, lead days, minimum order
- [M] Price list per supplier and item, with full price history
- [M] Purchase request, approval, order, goods received, bill: three-way match (!)
- [M] Short, damaged and substituted deliveries; supplier credit notes and returns (!)
- [M] Payables ageing and due-date reminders
- [S] Send orders by WhatsApp, email or PDF; standing orders
- [S] Receiving checks: temperature, expiry, photo (!)
- [S] Bill capture by photo with line matching
- [S] Compare supplier quotes; preferred and backup supplier
- [S] Supplier rebates, free goods and consignment stock (!)
- [S] Post-dated cheque register, still common in the UAE [BK] (!)
- [D] Supplier e-invoice intake straight into stock and payables
- [D] Supplier portal and anonymous price benchmark

### 7.17 Multi-branch, multi-brand, central kitchen and franchise
- [M] One login across branches with consolidated reports
- [M] Central menu with local overrides
- [S] Several brands from one kitchen, separate menus and reports
- [S] Central kitchen: production plan, batch, internal order, dispatch, transfer price (!)
- [S] Multiple legal entities and TRNs in one account (!)
- [S] Franchise: royalty, marketing fee, locked menu, compliance score (!)
- [S] Branch groups, area managers, scheduled roll-outs
- [S] Food court, hotel outlets and shared stock
- [D] Branch benchmarking with plain-language causes

### 7.18 Accounting, cash flow and tax
- [M] Automatic daily journal from sales, tenders, tax, tips, discounts and cost of sales
- [M] VAT handling per line, VAT report and audit-ready export
- [M] Expenses, payables, receivables, bank and cash accounts
- [M] Card, cash and aggregator settlement matching to bank deposits (!)
- [M] Profit and loss by branch; balance sheet; cash-flow statement
- [M] Export to Xero, QuickBooks, Zoho Books, Tally and Odoo (!)
- [S] UAE e-invoicing through an accredited provider for B2B sales and purchases
- [S] Cash-flow forecast: rent cheques, payroll, suppliers, VAT, loan payments
- [S] Configurable levy stack: service charge, municipality fee, tourism levies, with correct VAT order (!)
- [S] Budget against actual; prime cost (food plus labour) daily or weekly
- [S] Fixed assets, depreciation, prepaid rent and licence fees (!)
- [S] Corporate-tax working papers; period lock (!)
- [S] Accountant login at no extra charge (!)
- [D] Daily true profit per branch, per channel and per dish

### 7.19 Staff, rota and payroll
- [M] Staff records, roles, PINs, documents
- [M] Clock-in and out, breaks, late and absence
- [S] Rota with labour-cost target, swaps and leave
- [S] Payroll with WPS file, allowances, deductions, advances, overtime, end-of-service
- [S] Expiry reminders: visa, labour card, Emirates ID, occupational health card, food-handler training (!)
- [S] Service-charge and tip distribution into payroll (!)
- [S] Staff app: rota, payslip, leave, announcements in several languages
- [S] Staff meal, breakage and uniform deductions, within legal limits (!)
- [S] Sales and upsell performance, commission
- [S] Training records and digital checklists
- [D] Rota suggestion from forecast covers

### 7.20 Compliance and food safety hooks
- [M] Bilingual tax invoice and receipt with required fields; sequential numbering with no gaps (!)
- [M] Retention and export of records for the legally required period
- [S] Fridge, freezer, cooking and delivery temperature logs, manual or by sensor (!)
- [S] Opening, closing and cleaning checklists with photo and signature
- [S] Batch trace: supplier to dish to customer, with recall report (!)
- [S] Document vault with renewals: trade licence, food permit, alcohol licence, civil defence, pest control, grease trap, music or entertainment permits (!)
- [S] Inspection mode: one screen with everything an inspector asks for
- [S] Incident log: illness, injury, allergen, complaint (!)
- [S] Alcohol controls: areas, hours, age check, pork and alcohol separation on menus
- [S] Calorie and allergen display where required
- [D] Food-safety submission to municipal platforms, **only once an official route is confirmed**

### 7.21 Reporting, alerts and AI
- [M] Sales by hour, item, category, channel, staff, table, tender and tax
- [M] Best and worst sellers for food and drinks separately
- [M] Voids, comps, discounts and refunds report
- [M] Live owner app, with a daily summary by WhatsApp or email
- [M] Every report exports to Excel and PDF; figures match between reports (!)
- [S] Alerts: low stock, high void, cash short, late order, device offline, price rise, negative margin
- [S] Comparison with last week, last year, Ramadan and public holidays on the lunar calendar (!)
- [S] Custom report builder; scheduled reports
- [S] Sales forecast
- [D] Ask in Arabic or English: "Why was profit lower last week?"
- [D] Suggested actions with expected value, never applied without approval

### 7.22 Segment packs
- [S] **Cafe**: cup and size matrix, milk swap, barista label, coffee calibration waste, loyalty stamps, name on cup (!)
- [S] **Bakery and sweets**: sale by weight, pre-orders with design notes, end-of-day markdown (!)
- [S] **Cloud kitchen**: multi-brand, no tables, packing station, rider waiting board
- [S] **Catering**: quotation, per-head menu, event pick list, equipment hire, progress invoices (!)
- [S] **Hotel and beach club**: room posting, sunbed map, day passes, package inclusions (!)
- [S] **Buffet and brunch**: per-head, beverage tier, children, time limit
- [S] **Food truck and events**: mobile data, battery, cashless, pop-up branch for a day (!)
- [S] **Staff canteen and meal plans**: prepaid balance, company billing

### 7.23 Hardware
- [M] Runs on Android, iPad, Windows and the browser; no proprietary device
- [M] Receipt and kitchen printers over network, USB and Bluetooth; Arabic printing tested (!)
- [M] Cash drawer, barcode scanner, customer display
- [M] Integrated card terminals
- [S] Label printer, scale, KDS bump bar, kiosk, order-ready screen
- [S] Card or wristband login; caller ID box; buzzers
- [S] Device health page and remote assistance (!)
- [S] UPS and 4G failover guidance in the standard kit list (!)
- [D] Published tested-hardware list with UAE suppliers and prices

### 7.24 Platform, offline, self-hosting and security
- [M] **Offline mode**: orders, kitchen printing, cash, table moves and receipts keep working between devices on the local network
- [M] No lost or duplicated order on reconnect; visible sync status (!)
- [M] No dependence on one main till (!)
- [M] Automatic backup, tested restore
- [M] Encryption, multi-factor login for managers, device revocation
- [M] Card data never stored by us
- [M] Data export at any time, including on leaving (!)
- [S] **Self-hosted edition**: one installer on a mini-PC, same features, safe updates with rollback, licence that survives long internet loss (!)
- [S] Secure remote access for owners without opening router ports (!)
- [S] Hybrid: local server plus cloud copy; switch between cloud and local later
- [S] Public API, webhooks, sandbox and API keys by scope
- [S] UAE data-hosting option
- [S] Status page and uptime target
- [S] White-label and reseller console
- [S] Update windows that avoid service hours (!)
- [D] Spare-till takeover in under a minute after a device failure

### 7.25 Onboarding, migration and commercial
- [M] Set-up wizard by venue type with sample menu, tables, taxes and roles
- [M] Import of menu, modifiers, recipes, suppliers, guests, gift-card balances, loyalty points, opening stock (!)
- [S] Importers for Foodics, Sapaad, Loyverse, Petpooja and Excel
- [S] Parallel-run mode and go-live checklist (!)
- [S] In-app training, videos in several languages, practice mode
- [S] Support with published response times, phone and WhatsApp, evenings and weekends (!)
- [S] Trial without card; clear exit terms
- [S] Seasonal pause for venues that close in summer (!)
- [D] Self-service go-live in one day for a cafe

---

## 8. Pricing recommendation [INF, from the evidence above]

**Principles**: per branch, not per till or user. No commission on orders. Publish prices in AED. Annual billing with about two months free.

| Plan | For | Suggested AED/branch/month (annual billing) | Why this number |
|---|---|---|---|
| **Start** | Cafe, kiosk, food truck | **149 to 199** | Foodics Starter 199, Nymbl 150, delEat Tab 149. Include basic stock and QR ordering to beat Starter. |
| **Restaurant** | Full service, one branch | **399 to 499** | Foodics Basic 375 lacks loyalty and aggregators; Advanced is 556. CompuCash Premium 500. delEat Command 499. At 449, the year costs AED 5,388, at the low end of the 5,000 to 10,500 band. |
| **Complete** | Everything: accounting, payroll, reconciliation, reservations, marketing | **799 to 999** | Under delEat Complete (1,199) and less than half the ~2,058 specialist stack. At 899, the year costs AED 10,788. |
| **Nightlife pack** | Bars and clubs, on top | **+399 to 699** per venue | Club tools list at USD 299 to 500, about AED 1,100 to 1,836. |
| **Group / franchise** | 5+ branches | Quote, from ~15% volume discount | Enterprise rivals are quote-only, so a published starting price stands out. |
| **Aggregator connector** | Any plan | Include in Complete; **+99 to 199** elsewhere, after checking middleware cost | Reported middleware prices of USD 60 to 119 per location (AED 220 to 437) are dated. Direct integrations would protect margin. |

**Self-hosted**: offer the same plans at the same annual price, plus a one-time set-up of about AED 1,500 to 3,500 and hardware at cost. Local one-time licences sell for AED 999 to 3,499, but those are basic products. A cheap perpetual licence would undercut our own support income. If a buyer insists, quote roughly three years of subscription up front plus about 18 to 20% yearly maintenance.

**QR payments**: pass through the acquirer's rate with no margin at first. The reported market range is 2.2 to 3.4%, and one rival advertises 0%.

**First-customer offer**: 10 to 20 founding venues at 50% for 12 months, free migration, in exchange for reviews and case studies. Independent reviews are what the newer UAE vendors lack.

**What would change this recommendation**: a real quote from delEat, Foodics and Restroworks, middleware wholesale prices, and five to ten owner interviews on what they pay in total today.

---

## 9. Conflicts and open questions

| Topic | Conflict or gap | How to close it |
|---|---|---|
| All vendor prices | Read through search extracts, not live pages | Open each page; allow the vendor domains in the network settings |
| Foodics Advanced | One profile shows AED 417; the vendor page and others show 556. We use 556. | Ask for a quote with KDS, two tills and delivery apps |
| TajerGo and DineOpen | Their own pages disagree | Check live pricing |
| delEat delivery apps | "Live" on one page, "certification pending" on another | Demo with a real Talabat order |
| Servme | Directories show the same numbers per year; the vendor page shows per month. We use per month. | Quote |
| Careem Food | One blog says it left the UAE; newer evidence shows it active | Confirm with Careem partners |
| Foodwatch and newer Dubai platforms | Blogs disagree on the current platform. No API evidence found. | Ask Dubai Municipality; see compliance research |
| e-Invoicing and restaurant B2C | B2C reported as excluded for now; amended in 2026 | Read the ministerial decisions; tax adviser |
| Offline limits | Mostly marketing claims | Unplug the router during each competitor demo |
| Reddit and UAE owner opinion | Not searchable here | Owner interviews |

**Domains to allow for a follow-up check of primary pages**: foodics.com, help.foodics.com, sapaad.com, deleat.io, syrve.com, petpooja.com, compucash.ae, tajergo.ae, dinepad.ae, supy.io, servmeco.com, eatapp.co, reelo.io, tabz.ae, qlub.io, integration.talabat.com, developers.deliveroo.com, api-docs.mykeeta.com, mof.gov.ae, trustpilot.com.
