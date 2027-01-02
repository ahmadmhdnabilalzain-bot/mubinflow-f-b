# Purchasing

**Purchasing** (`modules/purchasing`): suppliers and their price lists, order suggestions and orders, receiving goods, supplier bills and credit notes.

## How it works

- Suggestions: what is under its reorder level, minus what is already ordered, rounded up to whole packs of the supplier who is cheapest per unit at their newest price.
- An order can repeat on chosen weekdays ("Repeat this order"). At 06:00 each branch makes today's, at the supplier's price of the day; a person still sends it. Above the approval amount it waits for a manager.
- An order that arrived in part can be closed ("Nothing more is coming"); the rest is then suggested again.
- Something else delivered in place of an ordered line is received against that line (same unit): it counts towards it, and the order and the delivery say what it replaced.
- Goods past their date need a written reason to be accepted. A bill shows what it asks above or below the order's price.
- An order above the approval amount waits for someone with the approval right.
- A company can also say that a bill asking more than so many percent above the ordered price needs that right (a manager's PIN) before it is saved. Off by default. Only lines tied to a delivery of an order are compared.
- Receiving checks temperature and expiry, and can refuse packs. Stock takes the goods in from `purchasing.goods_received`.
- The scan of a bill opens only for people who may see purchasing. Delivery photos are open to colleagues, because the venue needs them offline.
- A bill is matched to what was received. `receiveNow` takes goods in with the bill. The same bill number cannot be entered twice.
- VAT is claimed only when the supplier and the company both have a tax number. Otherwise it is part of what the goods cost (`costOfLine`), in stock, in the books and in the VAT return alike.
- An order can be sent by email or by WhatsApp. Each try is a row in `purchasing.order_send`. The message holds a link: the supplier opens it and presses "We have this order", which works for both channels without anything from the mail company. Only a button press counts as confirmed, because mail scanners open links by themselves.
- WhatsApp goes through the inbox (`sendSupplierMessage`), so a reply lands there and the delivery state is the inbox's. Outside WhatsApp's 24 hours only an approved template may open a conversation: its name is a setting, its values are supplier, order number, company, link.
- Email goes through `infrastructure/email.ts`: a real sender (`POST {from, fromName, to, subject, text}` over https with a bearer token, answering `{id}`) and a practice one outside production. The account is kept in the cloud only.
- A bill can be read from a photo, a PDF or text. The file becomes a draft (`purchasing.bill_draft`), read outside any request by the cloud (or a venue with no cloud), through `infrastructure/bill-reader.ts`: Claude with the company's own key, or a practice reader outside production. A person checks it beside the picture; only their confirmation makes a bill, and a draft makes one bill only. Lines are joined by what was chosen before for the same wording of that supplier (`purchasing.line_alias`), else by an ingredient named in the wording. Totals that disagree with the lines are shown and left to the person.
- The Claude reader calls the Messages API over plain https (no SDK: no new dependencies), model `claude-opus-5-6`, answer held to a JSON schema. That model needs 30 day data retention on the key's organisation.
- The ledger says what was paid (`ledger.supplier_paid`). A negative amount, such as a bounced cheque, reopens the bill.
- Supplier licences that run out within a month are announced.

Whoever may receive but not buy, such as a cook, sees no price on the receiving screen (`/purchasing/receiving`).
Their delivery is valued at what was ordered, else the supplier's price, else what it last cost; the bill puts it
right. A price their screen sends is not taken.

## With a server in the venue

- Ordering, receiving and bills work at the venue without a connection. An order sent at the venue leaves when the cloud has it.
- Suppliers and price lists reach every server. Orders, deliveries and bills belong to their branch. A payment made in the cloud follows its bill to the venue.
- A venue can only check bill numbers against its own branch. Two branches can enter the same number while apart; both are kept.
- The approval amount is set in the cloud.
- Licence warnings are raised by the cloud and by each venue server. They share a key, so the cloud keeps one.

## Open

- The real email sender and the WhatsApp template were never tried against a real service. Delivery reports of email services are not read.
- Reading bills was never tried against the real Claude API: it is tested with a stand-in that answers in its shape.
- Two servers can add a supplier with the same name while apart. Both are kept.

**Reading without a service.** With no reading service set up, a PDF is read on our own server from its text layer (`infrastructure/pdf-text.ts`, `domain/bill-text.ts`; no new package), and a photo or scan opens with an empty form beside it. The parser only copies what is printed and checks lines by quantity × price; what it cannot tell stays empty. It handles compressed and packed files, fonts with their own character tables and Arabic; not locked files or unusual compression. A reading service (`BillReader`) is the same interface and takes over once a company enters its own key.

**Comparing suppliers** (`/purchasing/prices`): each supplier's newest price list entry per ingredient, per kilogram, litre or piece; of a supplier's packs the cheapest counts.

**Tonight's order** (`/purchasing/tonight`, rule in `domain/tonight.ts`). Goods must last from tomorrow to the day before the delivery after this one, by the supplier's notice and delivery days. Each day is the average of the same weekday in the last four weeks with history (sales, preparation, waste, staff meals), raised in proportion when more guests are booked than usual for that weekday (per guest served at tables). The reorder level is kept as a floor. A supplier's minimum is reached by adding packs of what runs out soonest, never past its shelf life; otherwise the gap is shown. Accepted catering events add what their dishes take. On public holidays and in Ramadan (the company's holiday calendar) the usual use is changed by the buyer's own percentages, 0 unless set, since a new venue has no history to learn them from. Not used: weather (there is no source of it).

**Purchase requests** (`/purchasing/requests`, `purchasing.request`: kitchen, store keeper, manager). A list of things and quantities, no prices. A buyer turns it into one order per cheapest supplier in whole packs, or says no with a reason. The orders carry the request's note; approval limits apply as usual.

**Free goods.** A delivery line takes free packs; the money paid is spread over everything that arrived, in stock value, cost and the bill that follows.

**Consignment** (`/purchasing/consignment`). A consigned line is counted in stock but booked at nothing. Our own goods count as used first; what the shelf holds less than what is outstanding is "used", put down to the supplier who delivered first, and billed from that page at the agreed price. Unused goods can be given back. Stock value is (on hand - theirs), so it matches the books: used and unbilled counts against it until the bill comes. The nightly stock match books it as owed at the agreed price (account 2015), and the bill takes it back.

**Rebates** (`/purchasing/rebates`, cloud). A share of goods bought (bills less credits) in the agreement's days, from a minimum on. Received amounts are recorded by credit note or money and announced as `purchasing.rebate_received`; booking it is the ledger's.
**Preferred and backup supplier** (chosen on `/purchasing/prices`, `purchasing.preference`). The preferred supplier comes first in suggestions, tonight's order and requests, whatever the price; the backup when the preferred one has no price or is switched off; otherwise the cheapest.

**Supplier watch** (`/purchasing/watch`, `domain/supplier-watch.ts`). Last 90 days: value of due orders that arrived (weight 40 of 100), late or overdue (30), lines with refusals (10), average price change of what they sell (20, all lost at 20%). The page writes the message in the language of the screen; nothing is sent by itself.

**Supplier page** (`/supplier/:token`, cloud; `application/portal.ts`). A supplier without an account opens it with a link made on their panel under "Their page": one live link per supplier, shown once (only a fingerprint is kept), withdrawn or replaced at any time. It ends by itself after 90 days without use and when the supplier is switched off; they then read that it has ended. They see their own orders (not those awaiting our approval) and their own price list, nothing of anyone else. A confirmation counts at once. A changed quantity or date, a new price (only for things already on their list), a delivery note or a bill wait under `/purchasing/from-suppliers` until somebody accepts or declines; an accepted bill opens as a draft on the bill check screen. Raising a total above the approval limit needs someone who may approve. No price benchmark between customers: that would share their data.

**Returnable containers** (`/purchasing/returnables`, built by the nightlife package with supply-rest's agreement). Kegs, crates, gas bottles and deposit bottles, counted per branch from add-only rows. The deposit comes in on a supplier bill as a line on the account "Container deposits": an asset (1610), not a cost. Giving containers back turns their share of the deposit into a claim (1620), which the bookkeeper takes off a bill of that supplier or receives into the bank or safe. A count writes off what is missing (6906). A daily job reminds once about lots held longer than their days. Open: a supplier credit note entered on the bill screen against the deposit line would book the same money twice, so use "Deposit paid back" instead. VAT on deposits is left to what the supplier's bill says.

## Thaw and prepare (E63)

`/pos/prep-plan` (`stock.waste`): for today or tomorrow, what to take out of the freezer (ingredients stored frozen) and what to make ahead (prepared items whose batches are recorded). The day's use is the order proposal's own figure (`domain/tonight.ts` `expectedUse`: the same weekdays before, raised for extra booked guests, plus events, holidays and Ramadan), so the two never disagree. It includes what was wasted. A line is ticked by name (`purchasing.prep_tick`, travels with the branch).

Open: the weather is not counted; a prepared item made to order (no batches) is not listed, though what it takes out of the freezer is; nothing is known about what already lies thawing.

