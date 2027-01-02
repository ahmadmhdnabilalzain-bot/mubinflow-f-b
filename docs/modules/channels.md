# Delivery apps and own drivers

**Channels** (`modules/channels`): orders from delivery apps, each app's menu, checking what the apps pay out, profit per app, and the restaurant's own drivers.

**No real app was ever connected.** Deliverect, a middleman, is built from its published code; Talabat, Deliveroo, Keeta and UrbanPiper give their interfaces to partners only, and Careem, noon and Smiles publish none. Without a connection orders are typed in (under 20 seconds: number, tap the dishes, send), the menu is exported and uploaded on the app's site, and payouts are read from files. The test app behaves like a connected one and is refused on a live system.

## How it works

- What an app sends is only added (`channels.inbound`, one stable id per order and kind). What became of it (`channels.app_order`) is written by the server in charge of the branch, under a lock on the order number. Twice, late, out of order or also typed by hand: cooked once, booked once.
- An app order is an ordinary order on the `aggregator` channel (`placeAppOrder` in ordering): kitchen, stock, tax invoice, books. Prices are the app's; no service charge is added. The sale is invoiced when the food is ready, paid with method `aggregator`, so the books show the app owing it.
- Auto-accept only within limits; never with an unknown item, a late arrival, a closed store or (by default) a note. Unanswered orders ring on every screen and a manager is told.
- Who sells to the guest decides who the invoice is made out to. The research is not sure (docs/research/01), so each app account must be told; nothing is pre-filled.
- Payouts: columns are matched by a person, once per app. `domain/statement.ts` compares; `statement.test.ts` is the table for an accountant. Booking emits `payments.settled`: bank, commission as agreed, its VAT, and what is disputed stays owed by the app until it pays, is accepted as a cost, or the sale is reversed with a credit note.
- Profit of each dish on each app (`channels/application/dish-profit.ts`, E82): sales less commission, what the app kept beyond it, packaging and food, worst first. A whole order's costs are shared between its dishes by what each sold for. Commission comes from the payout files; an order on no file yet takes the contract's, and the row says so. A sale reversed after a refund counts its food and packaging with no sales. Advertising and riders are not split by dish.
- Alcohol and shisha are off app menus (`mayServe`), pictures made by AI are never sent, weighed dishes are not listed.
- Own drivers work on any order with an address, whichever module took it. Cash at the door is rounded to the till's coin and held by the driver until someone counts it in. Counting in takes a cash payment (`takePayment` of payments) into that person's own open shift, so it is in their blind drawer count. A short handover shows as a short drawer, and the handover record names the driver.
- When a driver leaves, a guest with a phone number gets the tracking link by WhatsApp or SMS (`sendTrackingLink` of inbox, text `driver_on_way`), where a channel is connected. Guests of delivery apps get nothing from us. Links use the address guests can open (`services.guestUrl()`), also on a venue server.

- A cancelled order whose sale is written also leaves the kitchen, the bag and the riders. Cancelling it by hand is a refund: a reason, and somebody who may give money back.
- A payout file counts each order once. Money above what clears our sales shows as "Cash over or short".
- A credit note written on an app sale anywhere reaches what the app owes, its profit and what a file was short of.
- A note that speaks of an allergy is read by a person before the order is accepted. Our own driver's order needs an address.
- What apps took shows under Money, Payments (`payments.app_money`), from the day of this change on.

## Couriers of other companies

- One driver per company (`infrastructure/riders/companies/`) behind the port in `infrastructure/couriers.ts`: quote, order, cancel, where the rider is, proof. Quiqup and Carriyo (which books several couriers) are built; none was tried with a real account. Neither is asked for a price: the venue types the one in its contract. The practice courier moves by the clock and is refused on a live system.
- The keys are kept on the server that books the riders and never travel (`channels.courier_connection`, sync `none`). A branch with its own server types them in on that server; after a move they are typed again.
- A booking calls the company inside the database transaction. If the save failed after the company had said yes, the rider would be booked there and unknown here.
- Booked per order at the price shown, or by itself when a courier is set so and no own driver is free (paid orders, about 40 minutes before a wanted time). Unpaid orders are refused: couriers here bring no cash back.
- The delivery row is the one own drivers use, so the board and the guest's tracking page follow either. The booking keeps the sale without VAT, the food cost and the rider's price, which is the order's profit on `/drivers?tab=couriers`.
- A courier's invoice file is compared line by line with the bookings (unknown, other amount, invoiced before). It books nothing: the invoice is entered as a supplier bill in purchasing.
- The app profit report of insights does not include the rider's price.

Jeebly, Lyve, Careem, noon Send and Uber Direct are listed with what is known about each and offer nothing to fill in.

## A driver's day

- `pos/my-deliveries` is the driver's phone: start and end work, leave with one or all ready orders, map, call, what to collect, delivered with a name or picture (`channels.delivery_proof` can require one), or why not.
- Change given to a driver is a pay-out of the giver's drawer and comes back as a pay-in when the cash is taken (`channels.driver_float`, only added).
- Pay: a fixed amount per time out of the door (orders taken together count once) and per hour on duty, to the minute. It is a report to hand to payroll; nothing is paid or booked from it.
- An expired licence, vehicle registration or delivery permit stops new orders being given. Insurance, visa and health card only warn.

## With a server in the venue

Apps can only call the cloud. An order travels to the venue by sync and is accepted there; the venue's answers travel back and the cloud sends them. While the venue has not been heard from for a minute, the cloud (by the account's setting) refuses new orders, tells the app the branch is closed, and warns the staff; the venue never cooks a refused order afterwards. At the till, orders can still be typed in from the app's tablet. When the line is back, the store is set to what the staff had last said.

## Connections

One file declares one company: name, account fields, abilities, whether it was ever tried, and where its interface was read (`sources`). App drivers are in `infrastructure/delivery/companies/`. Their keys are in `channels.app_connection`, kept in the cloud, which receives the orders and answers.

To check with the first real Deliverect account: the order status numbers and path, the order's field names, how a snooze is ended, and which signature header they send. One connection takes the orders of every app Deliverect carries, so commission and payouts are those of that one account.

Statement column names are offered as guesses on the first import. Commission counted on the price before or after the restaurant's discount is a setting.

From 1 January 2027 an order goes only to a rider whose permit is in date (`domain/rules.ts` `dispatchBlock`). A licence or vehicle registration that has run out stops them too. A courier is called as if such a driver were not there. A branch whose drivers use cars switches that off on the drivers page.

## Open

- A real connection, with a sandbox account of each app, and pushing menus and availability to it.
- The VAT return does not yet pick up the input VAT on commission that `payments.settled` books.
- Driver location and route order: both need the phone to report where it is. Zones and delivery fees belong to the shop that takes the order.
- Delivery of an app order by an own driver was tried only with typed orders and the test app.

## Summer midday ban

From 15 June to 15 September, 12:30 to 15:00, a rider gets no order unless the day they agreed to (this year) is on their file. A fleet of cars switches the rule off in the drivers page.
## Choosing a courier

Each courier account says which areas it goes to (words in the address; none means anywhere), its usual minutes and its place in the venue's order of preference. The venue's rule is cheapest, fastest or preferred (`domain/courier-choice.ts`). The dispatcher compares them and books one by hand, or "by rule", which asks the next when one refuses and never books dearer than the price shown. The automatic call uses the same rule among those allowed to be called by themselves. The trip's price goes into the order's profit as before. No courier gives a time to ask for, so the minutes are the venue's own.

## Food still cooking, and deliveries that fail

- A driver (or the office for them) who presses "left" or "delivered" while a dish is not ready is told which, and goes only on "I have the food" (`anyway`). The kitchen's tickets stay as they are and the kitchen is notified. Once out, nothing more is asked.
- A failed delivery shows its reason to the driver and on Drivers. The guest's order page says on the way, delivered or could not deliver (`platform/delivery-news.ts`), never why or who.

