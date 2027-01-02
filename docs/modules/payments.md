# Till, payments and shifts

**Payments** (`modules/payments`): money for a bill, gateways, refunds, shifts and drawers, payouts. Screens: `/pos/till`, `/pos/counter`, `/pos/pay/:check`, `/pos/shift`, `/pos/doubts`, `/pos/sales`, `/pos/deposits`, and `/money/*` in the back office.

## How it works

- The till makes the id of a payment. Sent again, it answers the same and takes nothing. Money of one bill is handled one request at a time.
- A card or online payment that is under way holds its part of the bill. An answer that never came is a payment in doubt: a person says what happened. Nothing is guessed.
- No money is taken for a bill that could not be invoiced: over AED 10,000 a company with a TRN needs its address first (`needsBuyerAddress` in `uae-rules`). Cash, card, online and account payments are refused with `buyer_address_needed`, and the till asks for it.
- A bill of nothing is closed from the pay screen, with its invoice.
- The pay screen lists what is on the bill with its sizes and choices.
- After a PIN sign-in on a paired till, waiter phone, kitchen or door screen, the person lands on that screen (`pages/public/device/screen.ts`).
- A paid bill goes to `applyPayment` of ordering with the same payment id, so the invoice and `payments.captured` book the money once.
- Gateways (Ziina, Stripe, and a built-in test one) sit behind `PaymentGateway`. Each restaurant uses its own account. Keys are sealed. Webhooks are signed, and payments are also checked back every minute.
- Only cash is rounded, to the coin set for the till. There is no card surcharge.
- A drawer is counted blind. Whoever takes or gives cash holds the shift row, so a close waits for them or they find it closed.
- A refund goes back the way the money came, with a credit note from tax. Online money is asked for last, and an unclear answer is kept as a doubt.
- Deposits are money held before a sale, used later as a payment method.
- Gift cards, paid credit and passes are sold at `/pos/gift-cards`. A card sent again shows its code only to whoever sold it, for ten minutes: the code is worked out from the payment's number and the company's key.
- A pass is used on a bill with its own button: covered units are billed at what those uses cost when bought, and paid with method `pass` (booked with the gift cards).
- A booking's deposit is paid online (`payBookingDeposit`) or at the till. `settleBookingMoney` keeps an agreed fee with its own tax invoice and returns the rest.
- Guests can buy a gift card for a friend at `/gift-card/<branch>`, switched on per branch on the till settings page once online payment and text messages are connected. Between AED 50 and AED 2,000. The card is made only when the payment company confirms the money; the friend gets the code by message, and the buyer sees it for a day. Names and the note may not hold web addresses. The friend's number is forgotten once the message is written.
- A card, pass or credit sale has a printed receipt. It carries the code only for whoever sold it, within the same ten minutes; the print job keeps it sealed, and screens show it masked.

## For other modules

- `startOnlinePayment(ctx, { purpose, checkId?, reference?, amountFils, tipFils, returnPath, language })` gives `{ paymentId, payUrl }`.
- `onlinePayment(ctx, paymentId)` gives `{ state, amountFils, tipFils, invoiceId? }`.
- Printers, the drawer and the card terminal are the `devices` module (`docs/modules/devices.md`). The drawer opens when cash is taken or given back and on every drawer action, and the receipt prints when a till payment completes a bill. With none set up, nothing happens and the browser prints.
- A card sent to a terminal stays waiting until `devices.terminal_answered` arrives. Saying "declined" or "unsure" by hand also stops an amount that has not reached the terminal.

## With a server in the venue

- Cash, cards, shifts and refunds of money paid at the till work without internet. Online payment needs internet. A payment company is connected, and payouts are recorded, in the cloud.
- Money is taken only by the server in charge of the branch.

## Open

- The Ziina and Stripe adapters were written without access to the live services and were never run against them. Try each with a test account before a restaurant uses it.
- Removing a reward on the pay screen gives the points back. Removing its discount on the order screen does not.
- The ledger finds the waiting account of a payout from the payments it has booked. A payout handled before them is taken from the card account, also when it was online money. A `method` in `payments.settled` would close this.
