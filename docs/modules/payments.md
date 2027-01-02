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
- Every restaurant uses its own account with its own payment company; the money goes straight there. See "Payment companies" below.
- Only cash is rounded, to the coin set for the till. There is no card surcharge.
- A drawer is counted blind. Whoever takes or gives cash holds the shift row, so a close waits for them or they find it closed.
- A refund goes back the way the money came, with a credit note from tax. Online money is asked for last, and an unclear answer is kept as a doubt.
- Deposits are money held before a sale, used later as a payment method.
- A deposit taken for an order (or for the booking or cake it belongs to) comes off that order's bill by itself, before cash, card, gift card or a guest's own phone payment, so every button asks only what is left. The cashier can set it aside with a reason and says whether it is kept for later or given back (`payments.deposit_answer`). An order is not called off, merged away or closed with money left over from its deposit until that is said. Jobs that cancel by themselves leave the deposit on the till's list.
- Gift cards, paid credit and passes are sold at `/pos/gift-cards`. A card sent again shows its code only to whoever sold it, for ten minutes: the code is worked out from the payment's number and the company's key.
- A pass is used on a bill with its own button: covered units are billed at what those uses cost when bought, and paid with method `pass` (booked with the gift cards).
- A booking's deposit is paid online (`payBookingDeposit`) or at the till. `settleBookingMoney` keeps an agreed fee with its own tax invoice and returns the rest.
- Guests can buy a gift card for a friend at `/gift-card/<branch>`, switched on per branch on the till settings page once online payment and text messages are connected. Between AED 50 and AED 2,000. The card is made only when the payment company confirms the money; the friend gets the code by message, and the buyer sees it for a day. Names and the note may not hold web addresses. The friend's number is forgotten once the message is written.
- A card, pass or credit sale has a printed receipt. It carries the code only for whoever sold it, within the same ten minutes; the print job keeps it sealed, and screens show it masked.
- Money given back onto a gift card or pass that has run out opens it for `refundedCardMonths` (12, at least 6) from that day; only what comes back is spendable, and the refund screen says until when. A card held by a chargeback takes nothing back: the refund is refused with the reason.

- A payment link for a bill or a deposit also offers the venue's ways of paying later (Tabby, Tamara, Aani) where they are connected.

## Treat a friend

- A guest picks dishes on `/treat/<branch>`, is told the last day it can be used, pays, and sends the link. The friend sees a four-character code; staff take the money off the bill as a deposit (its line reads "Treat CODE · name · dishes").
- It is a deposit: held as money owed, and whether it gets a tax invoice when received follows the company's answer to that question for booking deposits (`tax.choices`). Unanswered, VAT is on the friend's bill.
- Refused by the friend, or past its last day, it goes back to the card that paid. A company that will not take the refund leaves a notice to staff.
- Only dishes with one price and nothing to choose, from the online menu: no alcohol or shisha.

## Old payment pages and money too much

- A page of ours (practice page, posted form, card widget) opened for a bill that has since been paid or changed says so and takes nothing.
- When a bill is closed, its other open payment pages are closed at the companies.
- Replacing a guest's page (a changed tip or amount) is one step: the old page is closed at the company, the new payment is written, and only then is the old one given up. So a split part is never without its money, and no offer takes it away in between.
- A real company's own page cannot be changed by us. Money that arrives from it and finds no room on the bill is written down and sent back at once; the guest's screen says so. What the company will not send back waits for a person, as before. Money for a bill that only grew counts as a part of it.

## Payment companies

- One file per company in `infrastructure/gateways/`, found by `infrastructure/registry.ts`. There is no list anywhere else: not in contracts, the database or the screens.
- The file declares the name in both languages, the account fields (which are secret, which are needed), test and live address, what the company can do, the sources with their date, and `connect()`, which gives a `PaymentGateway`.
- The settings page (Money, Till and online payment) builds its form from the declaration. "Check connection" makes one harmless request and says whether the keys are taken.
- `confirmed: false` is shown to the owner as "not yet tried with a real account". It becomes true only after a real test.
- Secret fields are sealed one by one and never sent to a screen. `secretKey` and `webhookSecret` keep their old columns, so accounts saved before work unchanged.
- A callback is believed only when its proof is right, or when `readCallback` answers `askAgain` and the company confirms it. Every open payment is also asked about each minute.
- A payment in another currency or of another amount is never booked: a person looks. So is an answer that carries another payment's number.
- A company reached by a posted form or its own script gives `page` instead of `payUrl`; the guest sees `/api/payments/pay-page/<id>`. Companies send the browser back to `/api/payments/return/<id>`.
- A company that might pay twice when a refund is sent twice (`repeatableRefunds: false`) is never sent it again: a person looks in the company's dashboard and records it.
- One account of each `kind` can be on: one `card` and one `pay_later`. `startOnlinePayment` takes `provider` to use the other one.
- Adding a company: the driver file, a stand-in in `standins/<id>.ts`, then `contract.test.ts` runs it without further changes.

## The code on a bill

- The till's payment screen, the waiter's bill window, the customer screen and the printed bill show a QR code for one bill (one check). `GET /ordering/checks/:id/pay-qr` gives its address; `ordering/application/pay-qr.ts`.
- It opens MubinFlow's guest page for that bill, not the payment company directly, so the guest always sees what is open now. From there the venue's own company takes the money through the gateway port, so it works with every company.
- The guest may pay all or a share (1/2, 1/3, 1/4) and add a tip. When the money is confirmed the till closes the bill by itself, and prints the receipt where a receipt printer is set to print by itself.

| Case | What happens |
| --- | --- |
| Bill grew after the code was shown | The page shows the new total. A payment page already open with the old amount counts as a part |
| Bill became smaller, or was paid meanwhile | The money is written down and listed under payments in doubt for a person to settle |
| Two people pay the same bill | Money being paid is held for 15 minutes; the second is told what is left. Staff can stop a held payment |
| Code from yesterday | Works for 24 hours, then says it is old. A paid bill says it is paid |
| Bill split or joined after printing | The code says to ask the staff for the new bill |
| Practice bill, or no company connected | No code |

## Tabby, Tamara and Aani

Drivers in `infrastructure/gateways/`, beside one card company (kinds `pay_later` and `bank`). The venue switches each on under Money, Till settings, with its own account; the guest picks one on the page of a bill's code and gives a mobile number.

- Tabby: a checkout session, captured in full once authorised. Tamara: its in-store session, authorised then captured. Neither company's notices are signed as a whole, so none is read: every payment is asked about.
- Aani: Al Etihad Payments gives merchants no interface, so it goes through Network International (request to pay to the guest's number). There is no Aani code to scan yet: the server call for one was not found.
- None was tried with a real account. Each file says what is not confirmed.

## A card machine the till sends to

- While the machine has the sale, nobody types how it went. "Stop on the card machine" asks it to stop; its answer counts.
- Only when its answer is lost does a person decide (payments in doubt, `payments.resolve`), saying why. The payment is marked "not confirmed by the card machine" and the machine is asked again.
- If it then says declined, the bill opens again, the money is taken back out of the books and the manager is told. A bill that may not be opened (a guard, a delivery app bill, already credited) keeps it, and the manager is told to put it right.

## A table that pays in several bills

The pay screen shows all the bills of the table in a row, each with what is left or "paid", and the total still to pay. After one is paid, "Next: bill 2" goes straight on. "Ask the guest" shows a tip question in English and Arabic, with "No, thank you" as easy as the rest.

## Tap to Pay on a waiter's phone

No acquirer has a public way for a web app to start a tap on its phone app and check the result by our reference (`docs/research/11-tap-to-pay.md`, read 2027-01-02; most documentation hosts were blocked, so much of it is from search summaries). Network International, Magnati and NEOPAY publish no link or interface for their phone apps. Nomod has a link with the amount, but documents nothing that ties the charge back to our number. Adyen has an app-to-app interface that needs a contract and is not documented for web apps.

So nothing is built that pretends. The waiter types the amount into the bank's own app on the phone and says what it showed, as with a stand-alone machine.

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

- A venue with its own server: the code points at that server's guest address, so the guest's phone must reach it.
- The till that showed a code is not remembered: the receipt prints at the branch's default printer.
- Pay later and Aani are offered only on the page of a bill's code, not on table or web ordering.

- No driver has been tried against its real company. Try each with a test account before a restaurant uses it. What each could not confirm is at the top of its file and in `docs/build/reports/pay-online.md`.
- A company that only accepts a refund and finishes it later is recorded as given back when it accepts.
- Hold and capture is declared where a company offers it; nothing uses it yet.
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

## Fees and missing money

- Money, Fees and missing money (`payments.settle`): agreed fees per way of paying, company, card and where the card is from. The most precise rule counts; VAT on the fee is 5%.
- A payout that kept more than agreed (beyond a fils per payment) is listed with a claim letter and what became of it. A payout holding a payment no rule covers is never claimed.
- Money past its agreed day and in no payout is listed with a letter. Delivery app statements with open differences get their letter there too.
- The card comes from the company's answer or the machine (`infrastructure/card.ts`). Nothing said is nothing recorded.

**A payment's number survives a reload.** The till keeps it on the device from the moment a payment is sent until
the server answers or the bill shows the money, so a reload and a second press take nothing twice.

## Fair split (E45)

Who is at the table and who had what is kept beside a bill (`ordering.fair_split`). The rule is `fairShares` in
`packages/core`: drinks go over the drinkers, a dish over those named for it or every adult, children pay nothing, and
what is still open adds up to the fil whatever was paid before. Nothing on the bill moves: each person pays a part of
it, on the till or from the bill's code, and whose a payment is (`ordering.fair_payment`) is written before the money,
so a lost answer loses nothing. Money taken without naming a person counts for the table.

## Deposits

A bill is offered its own party's deposits only; anybody else's is found by name and asked about. What a paid bill
did not need stays on the till's header and in the deposit list until it is given back, and the guest's booking page
says what was used and what comes back.
