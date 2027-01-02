# Purchasing

**Purchasing** (`modules/purchasing`): suppliers and their price lists, order suggestions and orders, receiving goods, supplier bills and credit notes.

## How it works

- Suggestions: what is under its reorder level, minus what is already ordered, rounded up to whole packs of the supplier who was cheapest.
- An order above the approval amount waits for someone with the approval right.
- Receiving checks temperature and expiry, and can refuse packs. Stock takes the goods in from `purchasing.goods_received`.
- The scan of a bill opens only for people who may see purchasing. Delivery photos are open to colleagues, because the venue needs them offline.
- A bill is matched to what was received. `receiveNow` takes goods in with the bill. The same bill number cannot be entered twice.
- VAT is claimed only when the supplier and the company both have a tax number. Otherwise it is part of what the goods cost (`costOfLine`), in stock, in the books and in the VAT return alike.
- An order can be sent by email or by WhatsApp. Each try is a row in `purchasing.order_send`. The message holds a link: the supplier opens it and presses "We have this order", which works for both channels without anything from the mail company. Only a button press counts as confirmed, because mail scanners open links by themselves.
- WhatsApp goes through the inbox (`sendSupplierMessage`), so a reply lands there and the delivery state is the inbox's. Outside WhatsApp's 24 hours only an approved template may open a conversation: its name is a setting, its values are supplier, order number, company, link.
- Email goes through `infrastructure/email.ts`: a real sender (`POST {from, fromName, to, subject, text}` over https with a bearer token, answering `{id}`) and a practice one outside production. The account is kept in the cloud only.
- The ledger says what was paid (`ledger.supplier_paid`). A negative amount, such as a bounced cheque, reopens the bill.
- Supplier licences that run out within a month are announced.

## With a server in the venue

- Ordering, receiving and bills work at the venue without a connection. An order sent at the venue leaves when the cloud has it.
- Suppliers and price lists reach every server. Orders, deliveries and bills belong to their branch. A payment made in the cloud follows its bill to the venue.
- A venue can only check bill numbers against its own branch. Two branches can enter the same number while apart; both are kept.
- The approval amount is set in the cloud.
- Licence warnings are raised by the cloud and by each venue server. They share a key, so the cloud keeps one.

## Open

- The real email sender and the WhatsApp template were never tried against a real service. Delivery reports of email services are not read.
- Reading a bill from a photo.
- Two servers can add a supplier with the same name while apart. Both are kept.
