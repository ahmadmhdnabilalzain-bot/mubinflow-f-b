# Card terminal ECR interfaces in the UAE, part A

Read on 2027-01-02.

## How far to trust this

- The makers' web sites (network.ae, developer.network.global, magnati.com, neopay.ae, docs.geidea.net, docs.terminal.worldline-solutions.com) are blocked by this session's network settings. Nothing on them was opened. What is quoted from them comes from web-search extracts, which are machine summaries and may be incomplete or stale. Confirm them in a browser before relying on them.
- GitHub repository search, npm, Packagist, PyPI and pub.dev were queried directly. Maven Central search was blocked; only a direct path check on repo1.maven.org was possible, so Maven is not properly covered.
- "Not found" means not found by these searches. It does not prove that no document exists.

## Verdict

| Maker | Integration advertised by the company | Public official protocol or SDK for a UAE till |
|---|---|---|
| Network International (N-Genius POS) | Yes, cloud API | Not found |
| Magnati | Yes, DLL | Not found |
| Mashreq NEOPAY | Yes, several kinds including cloud/API | Not found |
| Geidea | Not seen in official pages found | Not found |
| Worldline | A public Terminal API exists (nexo) | Public, but nothing says it applies to the Middle East |

No driver for any of the four UAE acquirers can be written from public material. Each needs the specification from the company.

## 1. Network International, N-Genius POS

Official pages (search extracts only):
- https://www.network.ae/en/merchant-solutions/in-person-payments/integrated-payments says to "Connect cashier and till systems directly with Network POS terminals through cloud-based APIs", and separately to run a business app on a Network Android terminal.
- https://www.network.ae/en/merchant-solutions/in-person-payments/network-dine describes a restaurant product integrated with the cashier system and the terminal.
- https://networkglobal.sa/en/merchant-solutions/in-person-payment-solutions/point-of-sale-acceptance (Saudi site) mentions API and app-to-app connection of existing POS/ECR systems.

No endpoints, fields, status inquiry or operation list were found. The public developer material (developer.network.global, docs.ngenius-payments.com) that surfaced is for the online gateway.

Registries and GitHub: the `network-international` GitHub organisation (17 repositories in the search result) holds online payment SDKs and shop plugins and card management SDKs. None is named or described as terminal/ECR. npm `@network-international/*` packages are online/mobile payment SDKs (publisher `yehyatt`).

Not used: LS Retail documents an N-Genius plug-in (https://help.lspay.lsretail.com/Content/Plugins/LS-Pay-PSP-NI-NGenius.htm). It is a third party's page. It shows that an integration exists, not what the protocol is.

Conclusion: the interface is advertised but not published. Ask Network International for the POS/ECR integration specification.

## 2. Magnati

Official pages (search extracts only):
- https://www.magnati.com/en/payments-solutions/merchant/integrated-solutions/ says the electronic cash register is linked to an integrated payment device "using a dynamic link library (DLL)". It mentions reconciliation and protection against double swiping. No download or specification was found. The extract suggests the page is old.
- https://www.magnati.com/en/payments-solutions/merchant/in-store-payments/ mentions integrated card payments.
- Magnati announced restaurant software partners (Sapaad, Oxinus Spotlight) on magnati.com.

Registries and GitHub:
- npm `react-native-magnati-pos` 0.10.1 (2023-02-27) is NOT official: it is published from a personal account (`suprit12`, repository `supreetssethi/react-native-magnati-pos`). It bundles a binary named `FAB-e285BTLib-General-1.1-202210191140-release.aar`, which suggests a bank-supplied Bluetooth library. Its origin and licence are unverified. Do not build on it.
- GitHub `ParaLogicTech/magnati_pos` is third party and was not read.
- The GitHub account `Magnati` is unrelated (hobby repositories).

Note: one third-party directory (finlane.io) says Magnati merged into Network International in October 2025. Not verified from either company. Worth asking, because it may decide which specification applies.

Conclusion: a DLL interface is stated by Magnati; it is not public. Request it from Magnati. Also ask which terminals and operating systems the DLL supports, since a Windows DLL would shape the driver's design.

## 3. Mashreq NEOPAY

Official pages (search extracts only):
- https://www.neopay.ae/merchant-payment-solutions (and "merchant solutions") lists wired, wireless, PIN pad, app-to-app, mPOS and cloud/API integrations.
- https://www.neopay.ae/businesses-we-serve mentions terminals connected with merchant tablets and ECR systems.
- https://www.neopay.ae/docs/equipment-operating-manual-en.pdf states that installing third-party applications on the equipment is prohibited and that software changes must be agreed with Mashreq's IT support. This matters if an app-to-app design is considered.

No specification, endpoints or SDK were found. Same-named npm, Packagist, pub.dev and GitHub items (`neopay*`, `softlogic-gt/*`) showed no link to Mashreq; several are plainly other companies.

Conclusion: not published. Ask NEOPAY for the ECR specification, for each of the integration kinds it lists.

## 4. Geidea

- GitHub `GeideaSolutions` (12 repositories in the search result): Android, iOS, Flutter and React Native SDKs for the online gateway, sample apps, and shop plugins. None is for ECR or terminals.
- docs.geidea.net pages surfaced by search cover the online gateway (Checkout, tokenisation, pay by link, e-commerce SDKs). No ECR page surfaced.
- npm: `@geideasdk/payment-sdk-react-native` and the `geidea-*` UI packages are not ECR. `@lmnto/geidea-payment` and `@rawasi/payments` are third-party online gateway clients.
- Packagist `geidea/magento2-payment-module` is the online gateway. PyPI: `geidea`, `geidea-ecr`, `geidea-pos` do not exist. pub.dev: only `geideadesignframework` (UI components) by name.
- Maven: not properly searched (see above).

Third-party connectors (Odoo modules, e.g. https://webkul.com/blog/user-guide-for-odoo-pos-geidea-payment-terminal-integration/) describe a Geidea "Web ECR" Windows service and say it is for Saudi terminals. Others describe a direct TCP protocol. Neither is official and nothing was taken from them.

Conclusion: an ECR product seems to exist (third-party evidence only), but no official public interface was found. Ask Geidea UAE for the ECR SDK and confirm that it covers UAE terminals.

## 5. Worldline

No Worldline ECR document for the Middle East or UAE was found. Worldline's UAE news that surfaced is about online acquiring (a partnership with Telr).

Public official interfaces elsewhere, none stated to apply to the UAE:

### Worldline Terminal API (https://docs.terminal.worldline-solutions.com/), search extracts only
- nexo Retailer 5.1, JSON over REST. ProtocolVersion `5.1-WL1.0.0`.
- Synchronous payment: `/api/v1/merchants/{MERCHANT_ID}/terminals/{TERMINAL_ID}/payments/sync`. Release notes mention a move to `/api/v2/`, so check which is current.
- Asynchronous (preferred for production): 202 Accepted, then the result is posted to an HTTPS webhook; `NumberOfRetries` 0 to 3.
- Header fields named: ProtocolVersion, ExchangeIdentification, MessageFunction, InitiatingParty. The response carries the same exchange id.
- `Response` is Success, Failure or Warning, with `ResponseReason` and `AdditionalResponseInformation`.
- Abort exists (`/abort`, `AbortReason` any string). Reversal applies to the last transaction only. Pre-authorisation cancellation and tip amounts in the payment response are mentioned.
- NOT found: a status inquiry endpoint for a lost answer, refund request format, tip adjustment, capture. Do not assume them.

### Others
- TIM API (till integration, SIX/Worldline): https://six-tim.github.io/timapi/ ; the repository `six-tim/timapi` is publicly readable on GitHub. Aimed at the ep2 (Swiss/European) terminal range. Not examined further.
- Samport ECR REST API / Host2T: https://developer.samport.com/ (Nordic). Not examined.

Conclusion: ask the UAE acquirer that supplies the Worldline terminal which protocol that terminal runs. Do not assume the European Terminal API.

## What to do next

1. Send each of Network International, Magnati, NEOPAY and Geidea a request for: the ECR specification, transport (cloud, LAN, serial, app-to-app), operations (sale, refund, void, tip, pre-auth and completion, status inquiry), idempotency and reference fields, test terminal, certification steps.
2. Allow these hosts in the session's network settings to re-read the official pages in full: www.network.ae, developer.network.global, www.magnati.com, www.neopay.ae, docs.geidea.net, docs.terminal.worldline-solutions.com, search.maven.org.
