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

## Foreign cash

- The owner lists currencies and rates per branch (till settings). Foreign notes are a cash payment worth `foreignValueFils` (core): the rate, rounded down to the till's coin. Change is in dirhams.
- The drawer's expected dirhams leave the notes out. At close each currency is counted blind, valued as it was taken, and moved to the safe, so a missing note shows as a cash difference and the books stay exact.

## Chargebacks

- Recorded in the cloud against a card or online payment (`payments.chargebacks`, manager or accountant), for no more than is left of it. The case collects the slip number, the invoice and the order's history; photos or PDFs are added and never removed.
- Books (`payments.chargeback` event): money taken is held in "Money taken back by card companies, disputed"; won returns it to the bank; lost makes it a loss. The fee is an expense. The sale and its VAT stand: whether a lost one allows bad-debt VAT relief is for the tax agent.
- Money under an open or lost case is not offered for refund. Rows travel both ways, so a venue server knows too.

## Opening a closed bill again

- `payments.reopen` (manager, or their PIN) and a reason. The invoice gets a credit note for all of it at once. The check goes back to open with its payments still on it, and the order with it; its tables stay free.
- While open it can be changed like any unpaid bill. More to pay is paid as usual. Paid too much: `give-back` returns it the way it came, newest payment first, and writes a row of less than nothing on the check. Nothing owed either way: `settle`.
- Closing issues an invoice with `replacesInvoiceId`. It moves no money: the ledger books none from it, reports and tips count only payments marked `fresh`.
- Refused for delivery app bills, after a refund, and while another part of the table's bill is unpaid.
- "Refund" in Money, Invoices makes the credit note and moves no money. Cash, card, online, bank and card-code money is listed as owed on Money, Payments until "Give back" hands it over the way it was paid; what was charged to a room or an account comes off at once. The till does not offer owed money a second time. `taxApi.createCreditNote` alone records nothing as owed: screens use `paymentsApi.creditInvoice`.
- A code can be copied, shared or printed. A lost one is found by the buyer's phone (given at the sale, the guest it was sold to, or the number that paid online) and shown again with a manager's approval (`payments.find_code`); lists and logs hold only its end, and of the phone only a fingerprint.
- The day report tells sales by the day they were made and the drawer by the shifts opened that day, whenever in them the money moved. It names drawers still open and cash that went into another day's drawer, and shows a count only once every drawer of the day is counted.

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

**Tips from card slips.** A payment is never changed, so a tip keyed in after the terminal is a payment of its own:
nothing towards the bill, the tip, and `tips_payment_id` naming the card payment. Same day only, not after that
payment was paid out, never more than the bill. Staff tip shares and insights listen for it (`tipOf` on
`payments.captured`), because the invoice does not carry it.

**On account and the owner.** The house-account tender takes a real account only; a typed name is refused, because
nobody can be billed for it. With no account yet the till says so and links to where one is added. What the owners
eat or take is its own tender, "owner": it needs `payments.on_account` and a note of whose it was, and is booked to
"Money the owners took out".

**Payment links.** `payments.pay_link` says what to ask for: a bill, a booking's deposit or a house account, for how
long, and for how much (a part of a bill is said to be a part). What was paid is counted from the payments carrying
`link_id`, so a link is never paid twice: pressing Pay again gives the same payment page, and a paid, run-out or
withdrawn link takes nothing. The guest's page is `/pay/<token>`; it needs no sign-in and shows the venue, what the
money is for and the sum. Staff make, send (WhatsApp or text message through the inbox), show as a code and withdraw
links from the till's pay screen, a booking on the host screen and a house account. A deposit link does not check
that the booking still stands: money for a cancelled booking is settled by reservations as any late deposit.
