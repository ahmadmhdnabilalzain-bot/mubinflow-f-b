# Card terminal interfaces for a UAE till: Adyen, Stripe, Verifone, Ingenico/PAX, Nomod, Tap

Date read: **2027-01-02** (everything below). No payment API was called.

## How far to trust each item

- **[READ]** I read the file myself (vendor's GitHub repo or vendor-published npm package).
- **[SEARCH]** WebSearch's summary of the named page. The page itself could not be opened: docs.adyen.com, docs.stripe.com, nomod.com, developers.tap.company, verifone.cloud and developer.pax.us are not allowed by this session's network settings. Wording is the search tool's, not guaranteed verbatim. **Verify these before shipping a driver.**
- **[3P]** third party, not official.

Source snapshots: Adyen/adyen-openapi @80459a2 (2026-12-30), Adyen/adyen-node-api-library @aa1477c (2026-12-30), stripe/openapi @659d57d (2026-12-31, API 2026-12-16.endive), stripe/stripe-node @82fcffb (2026-12-17, v23.4.0).

## 0. Summary

| Provider | Enough to write a driver? | Ask-again-after-lost-answer |
|---|---|---|
| Adyen Terminal API | Yes | `TransactionStatus` by original ServiceID + SaleID |
| Stripe Terminal | Yes (API), but UAE availability unclear | GET reader, GET PaymentIntent |
| Verifone | Not yet (payment schema not obtained) | TransactionStatus exists (nexo) |
| Ingenico AXIUM | Partly; `recall_last` only, thin source | `recall_last` |
| PAX | No public official spec/SDK download found | unknown |
| Nomod | No in-person start API found; deep link only | only GET charges |
| Tap | Intent API exists (SDK), SmartPOS docs unverified for UAE | `GET /intent/{id}` |

## 1. Adyen Terminal API (nexo Sale-to-POI)

Sources: https://github.com/Adyen/adyen-openapi (`json/TerminalAPI-v1.json`, `json/CloudDeviceService-v1.json`, `json/CheckoutService-v72.json`), https://github.com/Adyen/adyen-node-api-library (`doc/TerminalApi.md`, `doc/CloudDeviceApi.md`, `src/security/*`, `src/services/terminalLocalAPI.ts`, `src/httpClient/*`). All [READ] unless marked.

### 1.1 Endpoints and auth

Current cloud ("Cloud device API"), POST:
- Test: `https://device-api-test.adyen.com/v1/merchants/{merchantAccount}/devices/{deviceId}/sync` (or `/async`)
- Live: `https://device-api-live.adyen.com` (Europe), `-live-au`, `-live-us`, `-live-nea` (Northeast Asia), same path.
- **Spec discrepancy:** TerminalAPI-v1.json text lists East Asia as `device-api-live-apse`; CloudDeviceService-v1.json lists `-nea`. Neither lists a Middle East region. The spec says to use the data centre chosen in the live Customer Area, the geographically closest one. Make the base URL a setting.
- `GET .../merchants/{merchantAccount}/connectedDevices`, `GET .../devices/{deviceId}/status` (`ONLINE`).
- Header `X-API-Key: <key>`; the key needs the "Cloud Device API role". `Content-Type: application/json`. `MessageHeader.POIID` should equal `{deviceId}`.

Older (still supported, no new development): `https://terminal-api-test.adyen.com/sync`, live `https://terminal-api-live{,-au,-us,-apse}.adyen.com/sync`.

Local: `https://<terminal-ip>:8443/nexo/`.
- TLS: trust Adyen's terminal root certificate; the library accepts a certificate CN matching `^(([a-zA-Z0-9]+-[a-zA-Z0-9]+)|legacy-terminal-certificate)\.(live|test)\.terminal\.adyen\.com$` instead of the hostname.
- Body is encrypted: `{"SaleToPOIRequest":{"MessageHeader":{...clear...},"NexoBlob":"<b64>","SecurityTrailer":{"AdyenCryptoVersion":1,"KeyIdentifier":"..","KeyVersion":1,"Nonce":"<b64>","Hmac":"<b64>"}}}`
- Key derivation: PBKDF2-HMAC-SHA1(passphrase, salt `AdyenNexoV1Salt`, 4000 iterations), 80 bytes = hmacKey[0..32], cipherKey[32..64], iv[64..80]. AES-256-CBC with IV = derivedIv XOR 16-byte random nonce. HMAC-SHA256 over the **plaintext** JSON.
- An Abort can return an empty body.
- Unencrypted local works in TEST only.

The Node library's default HTTP timeout is 30 s, far below a card payment. Set your own (see 1.7).

### 1.2 Header and IDs

```json
"MessageHeader": {"ProtocolVersion":"3.0","MessageClass":"Service","MessageCategory":"Payment",
 "MessageType":"Request","SaleID":"POS-1","ServiceID":"a1B2c3","POIID":"V400m-123456789"}
```
- Schema: `ServiceID` `^.{1,10}$`, identifies a message pair. `SaleID` identifies the sale system/till.
- [SEARCH] ServiceID: 1-10 alphanumeric, unique within the last 48 hours for that POIID.
- Every new message (including Abort and TransactionStatus) gets a **new** ServiceID and points to the original one in `MessageReference`. Persist SaleID/ServiceID/POIID **before** sending.
- `MessageCategory` enum: Abort, Admin, BalanceInquiry, CardAcquisition, Diagnosis, Display, EnableService, Event, GetTotals, Input, InputUpdate, Login, Logout, Loyalty, Payment, Print, Reconciliation, Reversal, StoredValue, TransactionStatus, None.

### 1.3 Sale

```json
{"SaleToPOIRequest":{"MessageHeader":{...},
 "PaymentRequest":{
  "SaleData":{"SaleTransactionID":{"TransactionID":"order-123","TimeStamp":"2027-01-02T10:00:00+04:00"}},
  "PaymentTransaction":{"AmountsReq":{"Currency":"AED","RequestedAmount":105.50}}}}}
```
Response: `SaleToPOIResponse.PaymentResponse` with `Response.{Result, ErrorCondition, AdditionalResponse}`, `SaleData`, `POIData.POITransactionID.{TransactionID,TimeStamp}`, `PaymentResult.AmountsResp.{AuthorizedAmount,TipAmount,Currency,...}`, `PaymentReceipt[]`.
- `Result`: `Success` | `Failure` | `Partial`.
- `ErrorCondition`: Aborted, Busy, Cancel, DeviceOut, InsertedCard, InProgress, LoggedOut, MessageFormat, NotAllowed, NotFound, PaymentRestriction, Refusal, UnavailableDevice, UnavailableService, InvalidCard, UnreachableHost, WrongPIN.
- Amounts are schema type `number` (ReversedAmount: double, max 99999999.999999). My inference: decimal major units, not fils. Convert carefully and test.
- `Partial` or `AuthorizedAmount` lower than requested must be handled, not treated as paid in full.

### 1.4 Abort (cancel while in progress)

```json
"AbortRequest":{"AbortReason":"MerchantAbort",
 "MessageReference":{"MessageCategory":"Payment","SaleID":"POS-1","ServiceID":"<original>","POIID":"V400m-123456789"}}
```
Header: `MessageCategory":"Abort"`, new ServiceID. Abort is not proof of no charge: read the original payment response or TransactionStatus afterwards.

### 1.5 TransactionStatus (recovery)

```json
"TransactionStatusRequest":{
 "MessageReference":{"MessageCategory":"Payment","SaleID":"POS-1","ServiceID":"<original>"},
 "ReceiptReprintFlag":true,"DocumentQualifier":["CashierReceipt","CustomerReceipt"]}
```
Response: `TransactionStatusResponse.Response`, `.MessageReference`, `.RepeatedMessageResponse.{MessageHeader, RepeatedResponseMessageBody.{PaymentResponse|ReversalResponse|...}}`.
- **Two levels of Result.** The outer `Result: Success` only means the original was found and completed. The payment outcome is the inner `RepeatedResponseMessageBody.PaymentResponse.Response.Result`.

### 1.6 Referenced refund / void (Reversal)

```json
"ReversalRequest":{
 "OriginalPOITransaction":{"POITransactionID":{"TransactionID":"<from POIData>","TimeStamp":"<from POIData>"}},
 "ReversalReason":"MerchantCancel",
 "ReversedAmount":20.00,
 "SaleData":{"SaleTransactionID":{"TransactionID":"refund-1","TimeStamp":"..."}}}
```
Header category `Reversal`. Required: `OriginalPOITransaction`, `ReversalReason` (CustCancel, MerchantCancel, Malfunction, Unable2Compl). Omit `ReversedAmount` for full. Unreferenced refund: a `PaymentRequest` with `PaymentData.PaymentType: "Refund"`.
A Success here means the request was accepted; the Checkout API reports final refund/cancel results by webhook (`REFUND`, `CANCELLATION`, `CANCEL_OR_REFUND`), and that asynchronous behaviour should be assumed for the books too.

### 1.7 Recovery rules [SEARCH]

Pages: https://docs.adyen.com/point-of-sale/basic-tapi-integration/verify-transaction-status , https://docs.adyen.com/point-of-sale/error-scenarios , https://docs.adyen.com/point-of-sale/error-scenarios/pos-timeouts , https://docs.adyen.com/point-of-sale/mobile-ios/build/tap-to-pay
- If no payment response after **120 s (local)** or **150 s (cloud)**, or a time-out response, and the connection is up: check the transaction status.
- `InProgress`: repeat the status request until an end state; **do not retry the original**. The pages disagree on pacing ("every five seconds" vs "no polling delay needed"). Use 5 s.
- `NotFound`: wrong POIID/SaleID/ServiceID, or the request never arrived. Check the IDs first; only then retry the original.
- A stuck request can block the terminal until it times out (usually 150 s).
- Safe driver rule (my recommendation): anything other than a definite Success/Failure stays "unknown"; never auto-send a new payment; let the cashier confirm on the terminal.

### 1.8 Tip, pre-authorisation, capture

[SEARCH] https://docs.adyen.com/point-of-sale/tipping/tipping-from-terminal , .../tipping/tipping-on-receipt , .../pre-authorisation , .../add-data/tender-options
- Tip on terminal: `SaleData.SaleToAcquirerData: "tenderOption=AskGratuity"`; tip returns in `AmountsResp.TipAmount` / AdditionalResponse (`posAmountGratuityValue`, `posadditionalamounts.originalAmountValue`, minor units). `AmountsReq.TipAmount` and `tenderOption` exist in the schema/library [READ].
- Pre-auth: `SaleData.SaleToAcquirerData: "authorisationType=PreAuth"` (optionally `manualCapture=true`). String is `key=value&...` or base64 JSON. Keep `pspReference` (in AdditionalResponse) and `adjustAuthorisationData`.
- Capture/adjust is the **Checkout API**, not the terminal [READ]: `POST /v72/payments/{paymentPspReference}/captures`, `/amountUpdates`, `/cancels`, `/refunds`, `/reversals`; `X-API-Key`; test `https://checkout-test.adyen.com/v72`, live `https://{PREFIX}-checkout-live.adyenpayments.com/checkout/v72`. Outcomes arrive by webhook. Send an `Idempotency-Key` header.

### 1.9 UAE [SEARCH]
https://www.adyen.com/en_AE/devices and https://www.adyen.com/press-and-media/ipp-product-launch-bundle list UAE in-person hardware and mobile options. New-model dates conflict between pages. Confirm models and region with Adyen.

## 2. Stripe Terminal, server-driven

### 2.1 UAE availability: conflicting, confirm with Stripe
- [SEARCH] https://docs.stripe.com/terminal/payments/regional?integration-country=AE : headed **private preview**; Visa and Mastercard; AED only; account and reader Location must be in the UAE; Location needs line1, state, country.
- [SEARCH] https://stripe.com/ae/terminal and /ae/terminal/devices : "not yet available in your country"; readers marked not available.
- [READ] the API's terminal tipping configuration has an `aed` key. This is not evidence of availability.
- Conclusion: **not generally available as far as found**; do not plan a UAE rollout without written access from Stripe. [SEARCH] Jaywan does not support Terminal (https://docs.stripe.com/payments/jaywan).

### 2.2 API [READ: stripe/openapi `latest/openapi.spec3.json`]
Base `https://api.stripe.com/`; `Authorization: Bearer <secret key>` (or basic); body `application/x-www-form-urlencoded`; `Stripe-Version`; `Idempotency-Key` on POSTs (stripe-node `src/RequestSender.ts`). Test vs live is chosen by the key.

| Action | Call | Fields |
|---|---|---|
| Create | `POST /v1/payment_intents` | `amount` (fils), `currency=aed`, `payment_method_types[]=card_present`, `capture_method=automatic|automatic_async|manual` |
| Send to reader | `POST /v1/terminal/readers/{reader}/process_payment_intent` | `payment_intent`, `process_config[skip_tipping]`, `process_config[tipping][amount_eligible]`, `process_config[enable_customer_cancellation]` |
| Cancel reader action | `POST /v1/terminal/readers/{reader}/cancel_action` | none |
| Reader state | `GET /v1/terminal/readers/{reader}` | |
| Capture | `POST /v1/payment_intents/{id}/capture` | `amount_to_capture`, `final_capture`, `amount_details` (includes tip) |
| Void uncaptured | `POST /v1/payment_intents/{id}/cancel` | `cancellation_reason` |
| Raise hold | `POST /v1/payment_intents/{id}/increment_authorization` | `amount` (new total) |
| Refund (online) | `POST /v1/refunds` | `payment_intent` or `charge`, `amount` |
| Refund on reader | `POST /v1/terminal/readers/{reader}/refund_payment` | `payment_intent` or `charge`, `amount`, `refund_payment_config[enable_customer_cancellation]` |
| Test | `POST /v1/test_helpers/terminal/readers/{reader}/present_payment_method` | `type`, `card_present[number]`, `amount_tip` |

Also: `payment_method_options[card_present][capture_method]=manual|manual_preferred`, `[request_extended_authorization]`, `[request_incremental_authorization_support]`.

- Reader: `status` `online|offline` ("We do not recommend using this field in flows that may block taking payments"); `action.type` (`process_payment_intent`, `refund_payment`, `collect_payment_method`, `confirm_payment_intent`, ...); `action.status` `in_progress|succeeded|failed`; `action.failure_code`, `action.failure_message`, `action.api_error` (reader software 2.42+ per stripe-node); `action.process_payment_intent.payment_intent`.
- PaymentIntent `status`: requires_payment_method, requires_confirmation, requires_action, processing, requires_capture, succeeded, canceled. Uncaptured intents are cancelled after 7 days by default.
- Refund `status`: pending, requires_action, succeeded, failed, canceled.
- Error codes (stripe-node): `terminal_reader_timeout`, `terminal_reader_offline`, `terminal_reader_busy`, `terminal_reader_hardware_fault`, `intent_invalid_state`, `idempotency_key_in_use`.

### 2.3 Recovery, tips, refunds [SEARCH]
https://docs.stripe.com/terminal/payments/collect-card-payment?terminal-sdk-platform=server-driven , https://docs.stripe.com/terminal/features/collecting-tips/overview , https://docs.stripe.com/terminal/features/refunds
- `terminal_reader_timeout` can be a **false negative**: the reader may have received the command. GET the reader (check `action.payment_intent` matches) and the PaymentIntent before doing anything.
- `cancel_action` cannot interrupt an authorisation (`terminal_reader_busy`).
- Webhooks can be late; do not reconcile from webhooks only.
- Reader offline after about 2 minutes without signal.
- `intent_invalid_state`: the intent is not in `requires_payment_method`.
- Safe rule (my recommendation): one PaymentIntent per bill, reused on retry; never create a second one while the first is not `canceled`; `succeeded`/`requires_capture` means charged/held.
- Tips: on-reader (automatic or manual capture) or on-receipt (manual capture, overcapture; an older page says US only). Only one method per intent. UAE support for tipping: not confirmed.
- `refund_payment` is documented for Interac (Canada). For card_present elsewhere the Refunds API appears to be the route, but I found no explicit statement.

## 3. Verifone

No official ECR/cloud SDK found on npm (only third-party ZVT and e-commerce/2Checkout packages). Verifone GitHub organisations could not be listed (GitHub API restricted here), so absence on GitHub is **not established**.

[SEARCH] https://verifone.cloud/docs/in-store-payments/Display , https://verifone.cloud/docs/status-api-based-serial-number
- "POS Cloud" uses nexo-style `SaleToPOIRequest` headers (MessageClass, MessageCategory, MessageType, ServiceID, SaleID, POIID).
- `GET https://{ENVIRONMENT}/oidc/poscloud/nexo/status/{serial}`, `POST .../oidc/poscloud/nexo/display`.
- `Authorization: Basic base64(userId:apiKey)`; optional `x-site-entity-id` (needed when a parent-level token is used).
- [3P, university-hosted copy of a guide, ~1.11.0, old] `.../oidc/poscloud/nexo/transactionstatus`, test host `cst2.test-gsc.vfims.com`.
- **Not obtained:** official payment, reversal, abort and transaction-status paths and schemas, live hosts, UAE availability. Needs verifone.cloud allowed, or the spec from Verifone/the acquirer. Do not assume Adyen's nexo details apply unchanged.

## 4. Ingenico and PAX

### 4.1 Ingenico AXIUM
[READ] npm `ingenico-axium-mcp` 1.2.1 (2026-07-27), author "Ingenico", maintainers @ingenico.com. It is a documentation helper; the bundled "findings" are lab notes, not the formal spec (it crawls the full docs at run time; I did not run it). https://www.npmjs.com/package/ingenico-axium-mcp
- AXL (APEX), **EMEA**, off-terminal: WebSocket JSON, port `50001`, persistent. Paths `/AXL/v1/transaction|device|printer` (older firmware `/NAR/v1/...`). (ARC-SI on port 1234 is North America/Fiserv.)
- Request: `{"request":{"header":{"endpoint":"/AXL/v1/transaction","flow_id":"unique"},"resource":{"txn_type":"sale","invoice":"ord_1","amount":{"transaction_amount":{"value":2500}}}}}` (minor units).
- `txn_type`: sale, refund, void (`ref_num`), preauth, preauth_completion (`ref_num`), auth_only, force_sale, tip_adjustment (`ref_num`, `amount.tip_amount.value`), transaction_adjust, recall_last, settlement.
- Replies: `response.resource.status` ok/error, then `event` with `status` processing | idle | completed | error. Result: `txn_status` `APPROVED`|`DECLINED`, `host_response_code` `00`, `ref_num`, `error_info.text`.
- Recovery: only `recall_last` ("most recent transaction"). No lookup by own id seen; `flow_id` is not usable for chained operations. Compare `invoice`/amount; whether recall_last returns invoice is not stated.
- Whether a UAE acquirer enables AXL on its terminals: **unknown**. Many UAE terminals run the bank's own app.

### 4.2 PAX (POSLink)
- No official public download or protocol spec found. developer.pax.us is blocked here, so its contents were not checked.
- [3P] POSLink jars are redistributed in `@haroldtran/react-native-pax` 1.1.0 (`POSLink_Semi_Android_Plugin_V2.02.00`), default port 10009, transports TCP/SSL/HTTP/HTTPS/UART/USB/AIDL/Bluetooth, request field `ecrRefNum`. Not an official source and no licence from PAX for the jars is evident: **do not build on it**.
- Treat as **only via PAX or the acquirer** (inference from the absence of a public source).

### 4.3 UAE bank ECR protocols
No public spec found for Network International, Magnati, Emirates NBD or others (WebSearch only). Treat as **under contract / not found**. Ask each acquirer for: ECR spec, terminal models, transport, and the "get last / get by ECR reference" message.

## 5. SoftPOS

### 5.1 Nomod
[SEARCH] https://nomod.com/docs/integrations/deep-linking , https://nomod.com/docs/nomod-api , https://nomod.com/docs/api-reference/retrieve-charge , .../fetch-charges , .../refund-charge , https://nomod.com/docs/creating-inperson-payment
- REST `https://api.nomod.com/v1`, header `X-API-KEY`: `GET /charges`, `GET /charges/{id}`, `POST /charges/{id}/refund`, links and checkouts. **No endpoint to start an in-person charge found.**
- In-person start is a deep link on the same phone: `nomod://charge/create?amount=10.00&currency=USD` with optional discount, tip, external ID and callback URL. Exact parameter names were not obtained.
- Webhooks: charge.created, charge.authorised, charge.completed, charge.failed (signed).
- Tap to Pay: AED charges only, per the in-person guide.
- Not found: pre-auth/capture, void, cancel of a pending in-person charge, idempotency, lookup by external ID. Not usable as a till-driven terminal from a server.

### 5.2 Tap Payments
[READ] npm `@tap-payments/node` 0.1.4 (2026-07-14), published from tap.company accounts. https://www.npmjs.com/package/@tap-payments/node (repo named: github.com/Tap-Payments/tap-payments-api-sdk)
- Base `https://api.tap.company/<apiVersion>/`; `Authorization: Bearer <secret>`; `Idempotency-Key` on non-GET.
- `POST intent/` body: `scope` (`CHARGE`|`AUTHORIZE`), `idempotent`, `merchant:{id, terminal_id}`, `order:{amount, currency, items}`, `post:{url}` (webhook), optional `customer`, `metadata`.
- `GET intent/{id}`, `POST intent/list`, `PUT intent/{id}/cancel`, `PUT intent/{id}/charge` (marked internal).
- `status`: CREATED, IN_PROGRESS, CAPTURED, CANCELLED, FAILED, EXPIRED. Refunds through the SDK's `refunds` resource.
- [SEARCH] https://developers.tap.company/docs/accepting-transactions-platforms , .../acceptance-smartpos-for-platforms , .../overview-of-acceptance-smartpos : POS creates an intent, the terminal is alerted; free terminal answers `INITIATED` (not in the SDK's status list), busy terminal gives HTTP 400; result by webhook. SmartPOS pages mention PAX A920Pro and KNET (Kuwait), for "platforms" onboarding.
- **Not confirmed:** availability in the UAE, softPOS/tap-to-phone start from another system, tips, who gets access (likely platform onboarding). Ask Tap.

## 6. What to do next
1. Write the Adyen driver first; it is the only fully specified path with real status recovery.
2. Allow docs.adyen.com, docs.stripe.com, verifone.cloud, developers.tap.company, nomod.com in the session's network settings and re-verify every [SEARCH] item.
3. Ask Stripe about the UAE preview before building.
4. Ask acquirers for ECR specs.
5. Driver contract for all providers: persist own reference before sending; states `approved | declined | cancelled | unknown`; never auto-retry from `unknown`.
