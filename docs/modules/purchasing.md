# Purchasing

**Purchasing** (`modules/purchasing`): suppliers and their price lists, order suggestions and orders, receiving goods, supplier bills and credit notes.

## How it works

- Suggestions: what is under its reorder level, minus what is already ordered, rounded up to whole packs of the supplier who was cheapest.
- An order above the approval amount waits for someone with the approval right.
- Receiving checks temperature and expiry, and can refuse packs. Stock takes the goods in from `purchasing.goods_received`.
- The scan of a bill opens only for people who may see purchasing. Delivery photos are open to colleagues, because the venue needs them offline.
- A bill is matched to what was received. `receiveNow` takes goods in with the bill. The same bill number cannot be entered twice.
- VAT is claimed only when the supplier and the company both have a tax number. Otherwise it is part of what the goods cost (`costOfLine`), in stock, in the books and in the VAT return alike.
- The ledger says what was paid (`ledger.supplier_paid`). A negative amount, such as a bounced cheque, reopens the bill.
- Supplier licences that run out within a month are announced.

## With a server in the venue

- Ordering, receiving and bills work at the venue without a connection.
- Suppliers and price lists reach every server. Orders, deliveries and bills belong to their branch. A payment made in the cloud follows its bill to the venue.
- A venue can only check bill numbers against its own branch. Two branches can enter the same number while apart; both are kept.
- The approval amount is set in the cloud.
- Licence warnings are raised by the cloud and by each venue server. They share a key, so the cloud keeps one.

## Open

- Sending orders by email or WhatsApp: the order is printed or marked as sent.
- Reading a bill from a photo.
- Two servers can add a supplier with the same name while apart. Both are kept.
