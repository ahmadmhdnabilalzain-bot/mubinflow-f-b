# Aani, Tabby, Tamara: payment method research

Date read for every source below: 2027-01-02.

## How to read this

The documentation hosts (docs.tabby.ai, docs.tamara.co, docs.ngenius-payments.com, aep.ae, docs.ziina.com and others) are blocked by the network proxy. No page on them was opened, and no payment API was called.

Confidence tags:

- **[CODE]** read in source published by the company itself (GitHub org or its package). Strongest evidence here.
- **[SNIPPET]** from a WebSearch summary of an official page. The page itself was not opened. Re-read it before building on it.
- **[INFERENCE]** my conclusion, not stated by a source.
- **[UNCONFIRMED]** not found.

Repositories cloned (latest commit date): tabby-ai/odoo-pos (2026-12-04), tabby-ai/odoo (2026-12-29), tabby-ai/m2-checkout (2026-12-08), Tamara-Technology/php-sdk (2026-10-05), Tamara-Technology/magento (2026-09-14), network-international/ngenius-common (2026-12-23), ngenius-woocommerce-plugin (2026-12-26), payment-sdk-android and payment-sdk-ios (2026-12-28). All under https://github.com/.

Note: Tamara's official org is `Tamara-Technology` (Packagist `tamara-solution/php-sdk` points to it). GitHub `tamara-solution` could not be searched. The npm package `tamara-sdk` was not verified as official and was not used.

---

## 1. Aani

### Direct merchant API from Al Etihad Payments

**None found.** [SNIPPET] Merchants are onboarded through licensed banks and payment service providers, who enrol them after consent. Early partners named for merchant QR: Magnati, Mashreq/NEOPAY, Network International.

- https://aep.ae/en/services/aani/
- https://aep.ae/en/frequently-asked-questions/small-merchants-and-sole-proprietors/
- https://aep.ae/en/news-media/press-releasesarticles/al-etihad-payments-launches-aani-an-instant-payments-platform-for-digital-transactions-in-the-uae/

[UNCONFIRMED] That no direct API exists at all, and that only licensed institutions may connect. I found no statement either way.

[INFERENCE] A software vendor should integrate through each venue's bank or gateway, not with AEP.

### Network International N-Genius Online (best evidenced) [CODE]

Source: https://github.com/network-international/payment-sdk-android and payment-sdk-ios

- The order response lists methods in `paymentMethods.card[]`, `paymentMethods.wallet[]`, `paymentMethods.apm[]`. Aani code is `"AANI"` in `apm`.
- The order's payment carries link `payment:aani` (`_embedded.payment[0]._links["payment:aani"].href`).
- SDK POSTs to that link. Headers: `Authorization: Bearer <access token>`, `Content-Type: application/vnd.ni-payment.v2+json`.
- Body: `aliasType` (`MOBILE_NUMBER` | `EMIRATES_ID` | `PASSPORT_ID` | `EMAIL`), one of `mobileNumber {countryCode:"+971", number}` / `emiratesId` / `passportId` / `emailId`, plus `source` (SDK sends `"MOBILE_APP"`), `backLink`, `payerIp`. This is a request-to-pay to the customer's alias.
- Response: `_links["cnp:aani-status"].href`, `_links.self`, `aani.deepLinkUrl`, `amount {currencyCode, value}`, `orderReference`, `outletId`, `reference`, `state`.
- Poll the status link (SDK: every 6 s, 5 min limit). `state`: `PENDING`, then `CAPTURED` or `PURCHASED` (success) or `FAILED`. On timeout the SDK says status unknown, check the order before retrying.

General N-Genius API [CODE] (ngenius-common, ngenius-woocommerce-plugin):

- Base: `https://api-gateway.ngenius-payments.com`, sandbox `https://api-gateway.sandbox.ngenius-payments.com`.
- Token: `POST /identity/auth/access-token`, `Authorization: Basic <API key>`, `Content-Type: application/vnd.ni-identity.v1+json`.
- Orders: `POST /transactions/outlets/{outletRef}/orders` with `application/vnd.ni-payment.v2+json`; `action` is `SALE`, `PURCHASE` or `AUTH`. `GET .../orders/{ref}` to read.
- Each venue has its own API key and outlet reference.

[SNIPPET] Android SDK v7.0.0 release notes mention Aani QR in the SDK (QR shown with a 5 minute countdown, polled every 5 s). https://docs.ngenius-payments.com/reference/android-sdk-release-notes-v7
[UNCONFIRMED] Server-side API to get an Aani **QR** payload (the code I read does alias request-to-pay; I did not find a QR request). Whether the server (not a mobile SDK) may call `payment:aani` with another `source`. Refund of an Aani payment. Which outlets get `AANI`.

### Mastercard Gateway (used by some acquirers) [SNIPPET]

https://na-gateway.mastercard.com/api/documentation/integrationGuidelines/supportedFeatures/pickPaymentMethod/browserPayments/aani.html

- Operation "Initiate Browser Payment", browser payment type `AANI_QR` or `AANI_RTP`, operation `PAY`. From API version 100. The payment service provider must enable it for the merchant.
- [UNCONFIRMED] Which UAE banks resell it with Aani enabled; refunds.

### Others

| Provider | Aani in online API |
|---|---|
| Magnati | [SNIPPET] named by AEP for merchant QR. No public online API for Aani found. |
| Telr | [UNCONFIRMED] Nothing found. |
| Ziina | [UNCONFIRMED] Nothing found. Payment intent API is `https://api-v2.ziina.com/api/payment_intent` [CODE in mirrors of the WordPress plugin, third-party mirror repos; SNIPPET https://docs.ziina.com/api-reference/payment-intent/create]. No Aani method parameter seen. |
| Mamo | [UNCONFIRMED] Docs snippet lists only `card` and `wallet` in `payment_methods`. https://docs.mamopay.com/reference/post_links |

---

## 2. Tabby

### Hosts, keys, test and live [CODE]

- UAE: `https://api.tabby.ai` (AED). KSA: `https://api.tabby.sa` (SAR).
- `Authorization: Bearer <secret key>`. `Content-Type: application/json`.
- Same host for test and live. The key decides: `sk_test_<uuid>` is test, `sk_<uuid>` is live.
- `merchant_code`: in the session body. Defaults `AE` / `SA`, but a merchant can have one per branch; it must exist in Tabby under the same secret key. Unknown code returns 401 with "merchant_code" in the message.
- `X-Merchant-Code` header: used on webhook endpoints.
- Rate limit (POS module README): live key 100 requests per 10 s per IP and key; test key about 5 pending QRs.

### Endpoints [CODE]

Sources: tabby-ai/odoo-pos `pos_tabby/models/tabby_api.py`, tabby-ai/odoo `payment_tabby/models/api.py`, tabby-ai/m2-checkout `Model/Api/Tabby/*.php`.

| Action | Call | Body |
|---|---|---|
| Create session | `POST /api/v2/checkout` | see below |
| Get payment | `GET /api/v2/payments/{id}` | |
| Update reference | `PUT /api/v2/payments/{id}` | `{order:{reference_id}}` |
| Capture | `POST /api/v2/payments/{id}/captures` | `amount`, `reference_id`; optional `tax_amount`, `shipping_amount`, `items[]` |
| Refund | `POST /api/v2/payments/{id}/refunds` | `amount`, `reference_id`, `reason` |
| Close | `POST /api/v2/payments/{id}/close` | none |
| Cancel session | `POST /api/v2/checkout/{session_id}/cancel` | `{}` |
| Text the link | `POST /api/v2/checkout/{session_id}/send_hpp_link` | `{}` |

`reference_id` makes capture and refund idempotent: Tabby processes it once and returns the first result even if a later call sends another amount (odoo `payment_transaction.py`).

Session body:
`lang` (`en`|`ar`), `merchant_code`, `merchant_urls {success, cancel, failure}` (web; the POS module omits it), `payment {amount, currency, description, buyer {name,email,phone}, order {reference_id, items[] {title, quantity, unit_price, reference_id, category}, tax_amount, shipping_amount, discount_amount}, shipping_address, buyer_history {registered_since, loyalty_level}, order_history[], meta}`.

Session response: `id` (session), `status` (`created` when usable, otherwise rejected), `payment.id`, `configuration.available_products.installments[0].web_url` and `.qr_code`, `configuration.products.installments.rejection_reason` (`order_amount_too_high`, `order_amount_too_low`, `not_available`).

### Amounts

Decimal strings in major units: `"100.00"`, up to 2 decimals for AED. [CODE] formats this way; [SNIPPET] https://docs.tabby.ai/api-reference/checkout/session-payload-model . For our system: fils / 100, formatted as a string, no floats.

### Statuses [CODE + SNIPPET]

`CREATED`, `AUTHORIZED`, `CLOSED`, `REJECTED`, `EXPIRED`. Payment carries `amount`, `captures[]`, `refunds[]`.

- AUTHORIZED: capture it. A partial capture stays AUTHORIZED; full capture goes to CLOSED.
- CLOSED with no captures means voided. Check captured minus refunded, not the status alone.
- Webhooks send lowercase status; compare without case.
- [SNIPPET] EXPIRED refers to the checkout session (default 20 min, status changes about 10 min later). After 21 days Tabby may capture an authorized payment itself. https://docs.tabby.ai/pay-in-4-custom-integration/payment-statuses , .../payment-processing

### Webhooks

[CODE] `GET|POST /api/v1/webhooks`, `PUT|DELETE /api/v1/webhooks/{id}` with `X-Merchant-Code`. POST body `{url, is_test}`; `is_test` follows the key. Magento plugin treats 4 as the maximum.

[SNIPPET] POST also takes optional `header {title, value}`: a static header Tabby sends with each notification. This is the only authentication; **no HMAC signature was found**. Tabby also publishes source IPs for allow-listing, and says to confirm by calling get payment. Up to 4 per merchant_code + key.
https://docs.tabby.ai/api-reference/webhooks/register-a-webhook , https://docs.tabby.ai/pay-in-4-custom-integration/webhooks , https://docs.tabby.ai/introduction/faq

[INFERENCE] Use a random header value per venue, compare in constant time, then re-read the payment before changing anything.

Webhook body fields used by official plugins [CODE]: `id` (payment id), `status`, `order.reference_id`.

### In-store: official [CODE]

tabby-ai/odoo-pos is a Tabby till terminal.

1. Create session. Extra fields: `payment.description` = terminal id; `payment.attachment {content_type:"application/vnd.tabby.v1+json", body: JSON string {latitude, longitude, timestamp "YYYY-MM-DDTHH:MM:SS.000Z"}}`.
2. Show the QR from `...installments[0].qr_code` (PNG, fetched without auth) or make one from `web_url`.
3. Optional SMS: set `payment.buyer.phone` (+971 5XXXXXXXX), call `send_hpp_link` once (a second send answers 429).
4. Poll get payment every 5 s. Till timeout 180 to 900 s, default 300.
5. On AUTHORIZED capture the full amount (`reference_id` `<payment id>-pos`). Treat as paid only when captured in full.
6. Cancel with the session cancel call. If cancel fails, read the payment: the customer may have paid.

Docs: [SNIPPET] https://docs.tabby.ai/offline-payment-methods/pos-integration and .../custom-payment-links
[UNCONFIRMED] Whether a venue needs Tabby to enable in-store separately; whether the attachment is mandatory.

---

## 3. Tamara

### Hosts and auth [CODE]

- Production `https://api.tamara.co`, sandbox `https://api-sandbox.tamara.co` (Tamara-Technology/magento `Api/Data/CheckoutInformationInterface.php`).
- `Authorization: Bearer <API token>`, `Content-Type: application/json`.
- The merchant gets three values: API token, notification token, public key (Magento plugin settings).

### Endpoints [CODE]

Source: https://github.com/Tamara-Technology/php-sdk (`src/Tamara/Request/*`)

| Action | Call |
|---|---|
| Online checkout | `POST /checkout` |
| In-store SMS link | `POST /checkout/in-store-session` |
| Void session | `POST /checkout/{checkout_id}/void` |
| Authorise | `POST /orders/{order_id}/authorise` |
| Get order | `GET /merchants/orders/{order_id}` |
| Get by our reference | `GET /merchants/orders/reference-id/{order_reference_id}` |
| Update reference | `PUT /orders/{order_id}/reference-id` |
| Cancel | `POST /orders/{order_id}/cancel` |
| Capture | `POST /payments/capture` |
| Refund | `POST /payments/simplified-refund/{order_id}` |
| Older item refund | `POST /payments/refund` |
| Webhooks | `POST /webhooks`, `GET|PUT|DELETE /webhooks/{webhook_id}` |

Money is `{"amount": <number>, "currency": "AED"}`. The SDK casts to float, so it is a JSON number in major units, not a string. [INFERENCE] Convert from fils only at the boundary.

Create checkout body: `order_reference_id`, `order_number`, `total_amount`, `description`, `country_code`, `payment_type`, `locale`, `items[] {reference_id, type, name, sku, quantity, unit_price, tax_amount, discount_amount, total_amount, image_url, item_url}`, `consumer {first_name, last_name, email, phone_number, ...}`, `billing_address`, `shipping_address`, `discount`, `tax_amount`, `shipping_amount`, `merchant_url {success, failure, cancel, notification}`, `platform`, `risk_assessment`, `expires_in_minutes`, `additional_data`.
Response: `order_id`, `checkout_id`, `checkout_url`.

Get order response includes `order_id`, `status`, `payment_type`, amounts. Authorise response: `order_id`, `status`, `order_expiry_time`, `payment_type`, `auto_captured`, `authorized_amount`, `capture_id`.

Capture body: `order_id`, `total_amount`, `items[]`, `shipping_amount`, `tax_amount`, `discount_amount`, `shipping_info {shipped_at, shipping_company, tracking_number, tracking_url}`. Response `capture_id`.
Cancel body: `total_amount`, `tax_amount`, `shipping_amount`, `discount_amount`, `items[]`. Response `cancel_id`.
Refund body: `total_amount`, `comment`.

### Statuses

Seen in official plugin code [CODE]: `new`, `approved`, `authorised`, `fully_captured`, `declined`, `expired`, `canceled`.
[SNIPPET] also `partially_captured`, `fully_refunded`, `partially_refunded`, `updated`. https://docs.tamara.co/docs/online-order-status-flow and .../in-store-order-status-flow

Timing [SNIPPET, confirm with Tamara]: session unpaid 30 min expires; approved but not authorised within 72 h expires; Authorise Order page says auto-capture 21 days after authorisation; status flow page says expiry of an uncaptured authorised order at 90 days. Auto-authorisation may be on for an account, so read the order before acting.

Flow: customer approves, notification arrives, call authorise, later capture. Cancel before capture, refund after.

### Notification and webhook verification [CODE]

Source: php-sdk `src/Tamara/Notification/Authenticator.php`, `NotificationService.php`.

- POST only. Token is a JWT in `Authorization: Bearer <jwt>` or query `?tamaraToken=<jwt>`.
- Verify HS256 with the **notification token** (not the API token). Failure: reject.
- Notification to `merchant_url.notification` body: `order_id`, `order_reference_id`, `order_status`, `data`.
- Webhook body: `order_id`, `order_reference_id`, `event_type`, `data`.
- Register body: `{url, events: [...], headers: {name: value}}`.
- The SDK checks only the JWT signature and expiry (library default), not the body. [INFERENCE] The body is not signed, so re-read the order from the API before acting. Pin the algorithm to HS256.

Event types: `order_expired`, `order_declined` [CODE]; [SNIPPET] `order_approved`, `order_authorised`, `order_canceled`, `order_updated`, `order_captured`, `order_refunded`. https://docs.tamara.co/reference/getting-started-with-webhooks

### In-store

SMS link, official [CODE]: `POST /checkout/in-store-session` with `total_amount`, `phone_number`, `items[]`, `order_reference_id` (required in SDK), optional `email`, `expiry_time`, `order_number`, `additional_data`, `locale`, `payment_type`. Response `order_id`, `checkout_id`, `checkout_deeplink`.
[SNIPPET] `expiry_time` 5 to 1440 min, ignored (15 min window) unless Tamara enables it. https://docs.tamara.co/reference/createinstorecheckoutsession

QR code [SNIPPET only, not in the SDK]: `POST /checkout/in-store`, required `amount`, `platform` and an `X-Device-Id` header; optional `locale`, `order_reference_id`, `order_number`, `additional_data`; returns `order_id`, `checkout_id` and a link to show as QR; 15 min default; poll get order every 5 to 10 s.
https://docs.tamara.co/reference/createinstoreqrcode , https://docs.tamara.co/docs/qr-code-pos-integration
[UNCONFIRMED] Exact request and response field names for the QR endpoint. Open that page before coding it.

---

## Before building, open these (hosts need to be allowed, or someone reads them)

1. Tabby register-a-webhook (header shape), POS integration.
2. Tamara create in-store QR, authorise, capture, webhook reference.
3. N-Genius: ask Network International whether an Aani QR or request-to-pay can be started server-side, and how to refund.
4. Each venue must ask its bank or gateway to enable Aani.
