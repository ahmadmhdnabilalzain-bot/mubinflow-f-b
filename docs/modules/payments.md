# Till, payments and shifts

**Payments** (`modules/payments`): money for a bill, gateways, refunds, shifts and drawers, payouts. Screens: `/pos/till`, `/pos/counter`, `/pos/pay/:check`, `/pos/shift`, `/pos/doubts`, `/pos/sales`, `/pos/deposits`, and `/money/*` in the back office.

## How it works

- The till makes the id of a payment. Sent again, it answers the same and takes nothing. Money of one bill is handled one request at a time.
- A card or online payment that is under way holds its part of the bill. An answer that never came is a payment in doubt: a person says what happened. Nothing is guessed.
- A paid bill goes to `applyPayment` of ordering with the same payment id, so the invoice and `payments.captured` book the money once.
- Gateways (Ziina, Stripe, and a built-in test one) sit behind `PaymentGateway`. Each restaurant uses its own account. Keys are sealed. Webhooks are signed, and payments are also checked back every minute.
- Only cash is rounded, to the coin set for the till. There is no card surcharge.
- A drawer is counted blind. Whoever takes or gives cash holds the shift row, so a close waits for them or they find it closed.
- A refund goes back the way the money came, with a credit note from tax. Online money is asked for last, and an unclear answer is kept as a doubt.
- Deposits are money held before a sale, used later as a payment method.
- Gift cards, paid credit and passes are sold at `/pos/gift-cards`. A card sent again shows its code only to whoever sold it, for ten minutes: the code is worked out from the payment's number and the company's key.
- A pass is used on a bill with its own button: covered units are billed at what those uses cost when bought, and paid with method `pass` (booked with the gift cards).
- A booking's deposit is paid online (`payBookingDeposit`) or at the till. `settleBookingMoney` keeps an agreed fee with its own tax invoice and returns the rest.

## For other modules

- `startOnlinePayment(ctx, { purpose, checkId?, reference?, amountFils, tipFils, returnPath, language })` gives `{ paymentId, payUrl }`.
- `onlinePayment(ctx, paymentId)` gives `{ state, amountFils, tipFils, invoiceId? }`.
- `setCardTerminal(terminal)` connects a card terminal. `setReceiptPrinter(printer)` in `features/payments/printing.ts` connects a receipt printer and drawer. Until then the browser prints.

## With a server in the venue

- Cash, cards, shifts and refunds of money paid at the till work without internet. Online payment needs internet. A payment company is connected, and payouts are recorded, in the cloud.
- Money is taken only by the server in charge of the branch.

## Open

- The Ziina and Stripe adapters were written without access to the live services and were never run against them. Try each with a test account before a restaurant uses it.
- No card terminal and no receipt printer is connected yet.
- Removing a reward on the pay screen gives the points back. Removing its discount on the order screen does not.
- The ledger finds the waiting account of a payout from the payments it has booked. A payout handled before them is taken from the card account, also when it was online money. A `method` in `payments.settled` would close this.
