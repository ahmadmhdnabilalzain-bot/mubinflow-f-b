# Cash recyclers a till could drive (UAE/GCC)

All reading dated 2027-01-02. Research only.
"Read" = I read the file or code myself. "Summary" = web search summary only.
Nothing was tested on a machine. Maker websites were mostly not opened; odoo.com, apgsolutions.com and
cashmag.fr did not resolve in this session (network settings), Odoo was read from GitHub instead.

## Bottom line
- I found no maker that publishes an official, open interface (docs or SDK) usable without a contract.
  This is "not found by search", not proof that none exists.
- The best public sources are POS-vendor code (Odoo S.A., LGPL-3: Glory, Cashmatic, CashDro), a community
  Odoo module (Cashlogy, AGPL-3) and a republished VNE protocol PDF. None is maker documentation.
- AED: no source confirms AED on any of these machines. Ask each supplier (model, firmware, note set, coin set).
- UAE sales: only Glory has UAE evidence (summary only).
- LGPL/AGPL code: use as protocol knowledge only after a licence decision; do not copy it in.

## Glory (CI-5, CI-10, CI-10X)
- Official open docs/SDK: none found. Odoo's comments cite an "IF Specification document" (pages 51-198)
  that is not in the repository; treat it as partner/contract material.
- UAE: Glory CashInfinity reported available via United MakGroup Technologies (about 5 years old, summary)
  https://www.hoteliermiddleeast.com/suppliers/world-class-hotels-need-world-leading-cash-management-technology-solutions
  ; procure.ae lists Glory incl. CI-5 (summary) https://procure.ae/pages/brand/glory
- Read: https://github.com/odoo/odoo/tree/19.0/addons/pos_glory_cash (by Odoo S.A.)
  - Transport: socket.io (EIO=3) on the machine, ws port 3000 / wss 3001; XML messages sent as "xml send".
  - Start: ChangeRequest {Id, SeqNo, SessionID?, Amount (minor units), Option type=1 allow cancel on change shortage}.
  - Status: StatusChangeEvent / StatusRequest (1 idle, 3 waiting cash, 4 counting, 5 dispensing, 13 error ...).
  - Cancel: ChangeCancelRequest. Also OccupyRequest/ReleaseRequest (several tills), InventoryRequest,
    CollectRequest, ResetRequest.
  - Result: ChangeResponse result code (0 success, 1 cancel, 10 change shortage, 100 device error);
    Cash type=1 is money in, type=2 change out, by denomination; TransactionId.
- Read: https://github.com/odoo/documentation (19.0, .../cash_machines/glory.rst): CI-5/10/10X only, firmware
  ISP-K05H/B v18.x only; ISP-K35 and K05H 19.x not supported; Node.js interface must be enabled; own TLS
  certificate; integration partner advised for setup.

## Cashmatic (SelfPay)
- Official open docs/SDK: none found. Credentials come with the machine from Cashmatic / the partner.
- UAE: no distributor found.
- Read: https://github.com/odoo/odoo/tree/19.0/addons/pos_cashmatic (Odoo S.A.) and cashmatic.rst
  - Local REST, POST JSON, HTTPS port 50301 (HTTP 80 in "trusted mode" / "Unsecured APIs").
  - /api/user/Login {username,password} -> token; /api/user/RenewToken; Bearer header.
  - Start: /api/transaction/StartPayment {amount (cents), reference}.
  - Status: /api/device/ActiveTransaction -> operation ("idle" when over), inserted, dispensed.
  - Cancel: /api/transaction/CancelPayment.
  - Outcome: /api/device/LastTransaction -> notDispensed (change owed to the guest).
  - Payout/refund: /api/transaction/StartWithdrawal. Reply envelope {code (0 = ok), message, data}.
- Community (unofficial), README read: https://github.com/paulinssss/CashmaticPaymentPlugin ,
  https://github.com/marelsrl/cashmatic-api (also has a commit-partial-payment call).
- A different port (7409) is reported by bessa docs (summary); confirm per model.

## Cashlogy (Azkoyen)
- Official open docs/SDK: none found. Integration manual M-23G-504-04 for CashlogyConnector is headed
  "CONFIDENTIAL DOCUMENT" (title seen in search results only; I did not open it):
  https://apgsolutions.com/wp-content/uploads/2014/09/M-23G-504-04.pdf . Treat as contract-only.
  Classic Connector is TCP/IP commands, e.g. Charge (summary).
- UAE: no distributor found. One reseller page lists "Middle East" with no partner (summary)
  https://www.moneypointsystems.com/us/products/azkoyen-cashlogy-pos-1500/
- Read: community module by Tecnativa, https://github.com/OCA/pos/pull/1557 (read from the PR ref;
  not present in the 18.0 branch)
  - ConnectorPlus REST at <url>/connectorPlus, header x-api-key.
  - Start: POST /charge {price (cents), ticketNumber, type, ...} -> id.
  - Status: GET /charge/status -> per id: result IN_PROGRESS / SUCCESS / CANCELLED, status e.g. DISPENSE_FAILED.
  - Cancel: module says ConnectorPlus has no cancel call; cancel on the machine screen.
  - Change given: not read by the module; response fields unknown.
  - Also POST /dispense, /init, /close, /backOffice.

## VNE
- Official open docs/SDK: none found. Vendor protocol PDF "VNE Automatic Cash Communication Protocol 3.04"
  (21/04/23) is republished in a community repo, whose notes say it arrived by vendor e-mail with a simulator.
  Not published by VNE; permission to reuse unknown. Ask VNE for it.
- UAE: no distributor found.
- Read (PDF pages 1-9): https://github.com/mix-systems/MixSystems.VneCashRecycler/tree/main/docs
  - POST JSON to https://<ip>/selfcashapi/ ; optional authKey on some installations.
  - Start: {tipo:1, importo: cents, opName, ...} -> {req_status, id}.
  - Status: {tipo:2, id} -> payment_status 1 done / 2 running; payment_details {amount, inserted, rest
    (= change given), status, not_returned}.
  - Cancel: {tipo:3, id, tipo_annullamento: 1 keep part paid, 2 return money}. Machine status: tipo 20.
- Community SDKs (unofficial): same repo (.NET, MIT, NuGet); npm @smartway.italia/automatic-cash-vne.

## CashGuard (StrongPoint)
- StrongPoint says APIs are provided for POS integration (summary)
  https://www.strongpoint.com/solutions/checkout-and-payment/cashguard-cash-management/
  No public docs or SDK found: contract/partner only as far as found. No protocol facts, no AED, no UAE seller.
  A Singapore partner integration is mentioned (summary) https://aralco.com/cashguard-integration-to-aralco-pos/

## Cashinfinity
- Glory's product family name, not a separate maker. See Glory.

## Toshiba, Hyosung
- Nothing found on a public POS interface or on UAE sales of a till-side recycler. Searches returned mostly
  bank/ATM or marketing pages. Not established either way.

## Also seen: CashDro (Spain, not in the asked list; UAE sales not checked)
- Read: https://github.com/odoo/odoo/tree/19.0/addons/pos_cashdro
  - GET http(s)://<ip>/Cashdro3WS/index3.php?operation=...&name=&password=
  - startOperation (type 4 payment, 3 refund; amount in cents) + acknowledgeOperationId; askOperation
    (state I/Q/E/F, total, totalin, totalout); cancel with finishOperation type=3.

## Suggested next steps
1. Ask UAE suppliers which machine they install and support for AED, and for the interface agreement.
2. Design one "cash machine" interface in the till (start, status, cancel, result with money in, change out,
   change still owed; plus payout), since all the protocols read fit that shape (Cashlogy lacks cancel).
3. Build against Glory or Cashmatic first only after a supplier confirms a test unit.
