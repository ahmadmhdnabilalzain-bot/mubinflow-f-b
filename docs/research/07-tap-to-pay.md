# Tap to Pay on a waiter's own phone, started from a web app (UAE)

Research date: 2027-01-02 (all URLs below read on this date). No payment API was called. No code was run from downloaded packages.

## How to read the evidence marks

- **[READ]** I opened the official page, repository or package myself.
- **[SUMMARY]** I saw only a WebSearch result: a model-written digest of the official page. Wording in quotes may not be verbatim. Re-read the page before coding against it.
- **[INFERENCE]** My own reasoning, not stated by any company.

Limit of this research: this session's network policy blocks nomod.com, docs.adyen.com, docs.ngenius-payments.com, docs.stripe.com, docs.geidea.net, developers.tap.company, docs.mamopay.com and docs.paymennt.com. Almost all documentation evidence is therefore [SUMMARY]. To close the gaps, allow those hosts (and network.ae, neopay.ae, magnati.com) and re-read.

## Bottom line

1. I found **no UAE bank acquirer** (Network International, Magnati, NEOPAY) with a public deep link, intent or server push that a web app can use to drive its SoftPOS app. "Not found publicly" is not the same as "does not exist": ask each for its contract-only integration guide.
2. The only documented "web link with amount" is **Nomod**. Nomod is itself the payment provider that holds the money, and its documentation does not show how to find that charge on the server by our reference. As documented it fails our essential rule.
3. **Adyen** has the only documented app-to-app Tap to Pay interface relevant to the UAE (Android only, contract needed). Using it from a PWA without a native app is not documented.
4. Every SDK route needs a native app. A web page cannot read an EMV card itself ([INFERENCE] / general knowledge: Web NFC handles NDEF tags only).
5. **No server API that pushes an amount to a SoftPOS app was found for anyone.**

## Table

| Company | (a) own app by link | (b) app-to-app | (c) SDK in our wrapper | (d) server push | Server check by OUR reference |
|---|---|---|---|---|---|
| Network International | none found | generic mention only | iOS Tap to Pay SDK (UAE) | to Network POS terminals (hardware), not SoftPOS | not shown for Tap to Pay |
| Magnati | none found | none found | none found | none found | none found |
| NEOPAY | none found | named, not documented | none found | "cloud/API" named, not documented | unknown |
| Nomod | **yes**, `nomod://charge/create` | same link | none found | none found | **not documented** |
| Adyen | Payments app links (Android) | **yes** | Android and iOS SDK | cloud Terminal API is for terminals, not this | TransactionID as merchant reference (to confirm) |
| Geidea | none found | none found | online-payment SDK only | none found | online orders only |
| Tap Payments | nothing found | nothing found | nothing found for Tap to Pay | nothing found | unknown |
| Stripe | n/a | n/a | SDK exists, UAE not listed | n/a | n/a |
| Mamo, Paymennt, Telr, Paymob | none found | none found | none found for Tap to Pay | none found | unknown |

## Network International (N-Genius)

- Apple lists Network International as a UAE Tap to Pay on iPhone provider. **[READ]** https://developer.apple.com/tap-to-pay/regions/ (UAE: Adyen, Arab Financial Services, Magnati, Network International; only Adyen is marked with an SDK there).
- Merchant apps: "My Network App" on Android needs the helper app "N-Genius Tap". **[SUMMARY]** https://www.network.ae/en/merchant-solutions/in-person-payments/tap-to-pay-on-android and https://docs.ngenius-payments.com/docs/mynetwork-app-faq . No intent, scheme or callback documented.
- iPhone SDK: "Apple Tap to Pay SDK Integration Guide for iOS". **[SUMMARY]** https://docs.ngenius-payments.com/docs/apple-tap-to-pay-sdk
  - Framework `AppleTapToPaySDK.xcframework`, Apple Tap to Pay entitlement, iOS 18.0+, UAE only.
  - Token from `outlets/{outletRef}/devices/auth` with a TID issued by NI and a device UUID; token expires in 8 hours.
  - `prepare()` then `processPayment(authToken, paymentType, amount, currencyCode, dryRun, callbacks)`. Amount is a string in minor units ("12550" = AED 125.50). Calls `POST /softpos/payment/card/purchase`.
  - Response has `reference`, `orderReference`, `state`. `getTransactions()`, `getTransactionDetails()`, `refundTransaction()`, `voidTransaction()`.
  - **The documented signature has no input for our reference.** If the app dies before reporting `orderReference`, our server cannot match the charge. This is a double-charge risk to raise with NI.
- Online gateway (different product): `GET .../transactions/outlets/{outlet}/orders/{order}` by NI's reference; order creation takes `merchantOrderReference` but lookup by it is not documented. Whether SoftPOS payments appear in this API is unknown. **[SUMMARY]** https://docs.ngenius-payments.com/reference/retrieve-order-status
- Public SDKs on GitHub are online checkout only. **[READ]** github.com/network-international (17 repositories listed; payment-sdk-android at commit of 2026-12-28, payment-sdk-ios, react-native-ngenius). A text search of the Android and iOS SDKs and the two npm packages for SoftPOS / tap-to-pay terms found nothing. I saw no Android Tap to Pay SDK.
- Cloud push: "Connect cashier and till systems directly with Network POS terminals through cloud-based APIs ... initiate payment requests remotely." **[SUMMARY]** https://www.network.ae/en/merchant-solutions/in-person-payments/integrated-payments . This is for hardware terminals. It is the realistic "venue's own acquirer" integration, but not phone tapping. The in-person page also mentions "app to app integration" with no specification. **[SUMMARY]** https://www.network.ae/en/merchant-solutions/in-person-payments
- Contract-only: TID, integration guide, ECR connection (Network "Schedule 3" terms, Dec 2023, **[SUMMARY]** https://www.network.ae/files/Schedule-3.pdf).

## Magnati

- Tap to Pay on iPhone runs inside Magnati's SwipeX app; onboarding through Magnati (merchantservices@magnati.com). **[SUMMARY]** https://www.magnati.com/en/tap-to-pay-on-iphone/ and /faqs/
- Magnati SoftPOS Android app launched 2022 (press releases). No public SDK, link, intent or API found. The npm package `react-native-magnati-pos` is described as "test" by an unrelated publisher: not official, do not use.

## Mashreq NEOPAY

- Merchant page names "app-to-app and cloud/API integrations" and Tap on Phone, without specifications. **[SUMMARY]** https://www.neopay.ae/merchant-payment-solutions
- Nothing public on parameters or verification. Contract-only: ask NEOPAY.

## Nomod

Source: https://nomod.com/docs/integrations/deep-linking **[SUMMARY]** (host blocked)

Documented example:

    nomod://charge/create?amount=10&currency=USD&discount=5&tip=1&external_id=order_1001&callback=https://yourwebsite.com/ordercomplete

| Parameter | Required | As reported |
|---|---|---|
| `amount` | yes | up to two decimals |
| `currency` | yes | ISO 4217. Tap to Pay is offered on AED charges only (https://nomod.com/docs/creating-inperson-payment) |
| `discount`, `tip` | no | fixed amount or percent not stated |
| `external_id` | no | a "non-unique identifer ... for example an order number" |
| `callback` | no | after a **successful** charge, the success screen shows and "after three seconds" the user is redirected to the URL |

- **Returned data: none documented.** No charge id, status or external_id appended to the callback. Nothing documented for decline or cancel.
- `nomod://charge/view?external_id=...` only opens the in-app Activities list filtered by that id.
- REST: `GET https://api.nomod.com/v1/charges` (header `X-API-KEY`; query `currency, customer_id, id, link_id, page, page_size, search, status, type`) and `GET /v1/charges/{id}`. https://nomod.com/docs/api-reference/fetch-charges , .../retrieve-charge **[SUMMARY]**
  - No `external_id` filter or field in either schema. `reference_id` is a read-only integer. `search` has no description.
- Webhooks `charge.completed` / `charge.failed`, Svix signed (`svix-id`, `svix-timestamp`, `svix-signature`); sample has `objectId` (`ch_...`), `referenceId`, `status`. External id not seen in the sample, which was cut off. https://nomod.com/docs/webhooks/how-webhooks-work **[SUMMARY]**
- **Verdict:** the server can verify a charge it knows the id of, but nothing documented links a deep-link charge to our `external_id`. Matching by amount and time is not safe (two tables with the same total). Before building, ask Nomod in writing: is `external_id` returned in the REST charge and webhook, or matched by `search`? Then prove it with one real test charge.
- Money flow: Nomod is the CBUAE-licensed acquirer/aggregator and pays out to the venue's bank; balances sit in pooled accounts in Nomod's name. Its pricing page calls itself commercial agent / merchant of record, its Regulated Services Terms say it is not the merchant's commercial agent. **[SUMMARY]** https://nomod.com/en-ae/pricing , https://nomod.com/regulated-services-terms . So it is "the venue's own provider" only if the venue chooses Nomod as its provider; it does not route to the venue's existing bank acquirer.

## Adyen

- UAE: Tap to Pay on Android and on iPhone listed as supported. **[SUMMARY]** https://docs.adyen.com/point-of-sale/ipp-mobile ; iPhone also **[READ]** on Apple's regions page.
- **Payments app (Android app-to-app).** https://docs.adyen.com/point-of-sale/mobile-android/build/payments-app **[SUMMARY]**, page about 14 months old.
  - Test form: `https://mobile-test.cdn.adyen.com/test/boarded?returnUrl=<URL-encoded>`; `.../board` with `boardingToken` (Base64URL) and `returnUrl`; `.../nexo` with `request` (Base64URL-encoded, encrypted Terminal API payment request, so the amount is inside it) and `returnUrl`. The answer comes back as an App Link. Live host example for Europe: `https://mobile.cdn.adyen.com`; the UAE host was not seen.
  - Each device is boarded with a server-issued one-time token (valid one hour). Needs API key with the "Adyen Payments app" role; Support must enable Tap to Pay and the role.
  - **[INFERENCE]** A server could build the encrypted request and a PWA could open the link with an https returnUrl. This is documented for a POS app, not a web page. Needs Adyen's confirmation and a device test.
- SDK route: Android Mobile SDK (minSdk 26, runs on Android 12+) and iOS. Sample repo **[READ]** https://github.com/Adyen/adyen-pos-mobile-android (needs an Adyen download API key).
- Verification: TransactionStatus request by the original SaleID and ServiceID; for Mobile SDKs it must be sent by the POS app on the device, not our backend. **[SUMMARY]** https://docs.adyen.com/point-of-sale/basic-tapi-integration/verify-transaction-status . Server side: our `TransactionID` is said to appear as the merchant reference in Customer Area and reports, which implies standard webhooks carry it. **Confirm this with Adyen**; it decides whether the route meets our rule.
- Contract: Adyen merchant account. Adyen becomes the venue's acquirer, not the venue's existing bank.

## Geidea

- Official GitHub SDK is online card payment (has `merchantReferenceId`), last commit 2024-11-01, no SoftPOS content in README. **[READ]** https://github.com/GeideaSolutions/Android-SDK
- Fetch-by-merchant-reference exists for gateway orders **[SUMMARY]** https://docs.geidea.net/docs/fetch-transaction-or-order-details-by-merchant-reference ; not shown to cover SoftPOS.
- "Geidea SoftPoS" on Google Play has package `io.nearpay.softpos.three` (NearPay-built; country not confirmed as UAE). https://play.google.com/store/apps/details?id=io.nearpay.softpos.three **[SUMMARY]**. NearPay publishes its own terminal SDK docs (Saudi and US seen), https://docs.nearpay.io ; whether any UAE acquirer offers it is unknown.

## Tap Payments

No official Tap to Pay / SoftPOS SDK or link found (searches of tap.company, developers.tap.company, GitHub org, npm). Online SDKs only. Ask Tap.

## Stripe

- Apple's UAE list does not include Stripe. **[READ]** https://developer.apple.com/tap-to-pay/regions/
- The UAE is not in Stripe's Terminal / Tap to Pay country lists seen. **[SUMMARY]** https://docs.stripe.com/terminal/payments/setup-reader/tap-to-pay (old snapshot). Treat as unavailable unless Stripe says otherwise.

## Mamo, Paymennt, Telr, Paymob, SurePay, others

- Mamo: no developer documentation for Tap to Pay or a link found. Third-party pages disagree on whether Mamo offers it.
- Paymennt: nothing found.
- Telr: online SDKs and remote API only (https://github.com/Telr-PG/telr-sdk-ios , **[SUMMARY]**); no SoftPOS found.
- Paymob: lists Tap to Pay through the Paymob App in its docs (https://developers.paymob.com/paymob-docs, **[SUMMARY]**); no link, intent or amount parameter documented.
- SurePay: the SoftPOS app on Google Play (`io.nearpay.softpos.four`, NearPay-built) showed no public integration docs. The npm `surepay-node-sdk` is a different (Vietnamese) SurePay: ignore. **[READ]**
- Ziina (UAE): has Tap to Pay apps and an online Payment Intent API (https://docs.ziina.com/api-reference/introduction, **[SUMMARY]**); no Tap to Pay link, SDK or terminal API found.
- EdfaPay (Saudi vendor): public SoftPOS SDKs with `orderReferenceId` on invoice calls, transaction lookup by id and webhooks sent from the phone. **[READ]** npm `edfapay-softpos-sdk-rn` 1.0.8. Native app needed; whether any UAE acquirer uses it is unknown.

## What this means for our product [INFERENCE]

1. There is no "just link from the PWA" option today that is both with the venue's bank and verifiable.
2. Safe rule for any route: server creates one pending payment per bill with a unique reference; the phone's answer only triggers a server check; book only on the provider's signed webhook or server query; block a second attempt while one is unresolved; let a manager resolve unknowns against the provider's portal.
3. Practical order:
   a. Record-only today: waiter takes the tap in the venue's bank SoftPOS app and records it as an unverified card payment, to be reconciled with the settlement report.
   b. Ask Network, Magnati, NEOPAY (questions below). Network's cloud API to its POS terminals is the nearest verifiable bank route.
   c. If phone tapping must be integrated now: trial Adyen Payments app (Android), or Nomod only after it confirms the reference question.
4. iPhone: no app-to-app route found at all; iOS needs a native app with a provider SDK and Apple's entitlement (https://developer.apple.com/tap-to-pay/, **[SUMMARY]**).

## Questions to send each acquirer

1. Can another app or web page start your SoftPOS app with an amount? Give the Android intent / link specification, and iOS.
2. Can we pass our own reference, and query by it from our server? Is there a signed webhook containing it?
3. What happens when the calling app is closed mid-payment? Is a repeated reference rejected?
4. Can your cloud terminal API address a SoftPOS phone?
5. Which SDK, certification, fees and onboarding apply for one venue, and for us as the POS vendor?
