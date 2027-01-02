# Packs for special venues

`modules/segments`: what a hotel outlet, beach club, caterer, bakery, café, cloud kitchen, buffet, canteen, food truck or group of branches needs on top of the rest. A page shows only in a branch of its kind (`venues` in its `route.ts`), and the server refuses the others (`pack_off`). The groups pages need two or more branches.

## How it works

Every pack sells through the ordinary order, till and tax invoice, so drawers, refunds, stock and books need nothing of their own. Where money is not at a till, payments has `payFromAccount`, `receivePayment` and `receiveForAccount`.

| Pack                | Rule                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hotel               | A room charge is saved first and sent to the hotel system after, so the hotel is never charged for something this system forgot. A refund sends a reversal.                                                                                                                                                                         |
| Package             | Per person per business day. The invoice keeps its full value with fees and VAT; the package part is owed by the hotel (`house_account`).                                                                                                                                                                                           |
| What the hotel owes | Choose its account on the room charges page (Money, Customer accounts, keeps it). Room charges and package meals go on it in the same transaction, with the tip; money given back comes off. The account has the month's statement and takes the hotel's payment. What was charged before the account was chosen is shown on that page, with a button that puts it on the account, dated as charged. |
| Till's room charge  | Closed, on screen and server, while a hotel system is connected (`guardTillMethod`).                                                                                                                                                                                                                                                |
| Sunbeds, day passes | Booking opens a bill. A paid booking is cancelled only after a refund.                                                                                                                                                                                                                                                              |
| Catering            | Quotations are versions that are only added. Money received gets its own tax invoice, which carries its share of every quoted line, so the parts add up to the quote.                                                                                                                                                               |
| Bakery              | Deposit through payments, never above the price. It counts when the cake is collected, and calling an order off says it is owed. A cake is not sent to the kitchen again when handed out. An order for a later day gets that day's price, and guests' online pre-orders are listed with the counter's. The end-of-day price is a catalog offer, so every till and phone charges it.                                                                                                                                                                                                                              |
| Café, cloud kitchen | Cup labels and bags are made from what was sent to the kitchen. A bag closes only with every line ticked.                                                                                                                                                                                                                           |
| Canteen             | Movements are only added; a balance is their sum. Prepaid money is a debt to the holder until eaten.                                                                                                                                                                                                                                |
| Central kitchen     | An order keeps the transfer price of the day it was asked. Rows have no `branch_id`, so both branches see them.                                                                                                                                                                                                                     |
| Franchise           | Net sales are noted from invoices and credit notes from the moment a branch is a franchise. The menu is head office's anyway: the platform lets only someone with the right in every branch change what all branches share.                                                                                                         |

## Decisions

- Catering is invoiced at the quoted prices with VAT inside, with no service charge or municipality fee. Add those as a quoted line if the tax agent says they are due.
- A place for a day is a real branch, closed afterwards, so its sales stay apart.
- The buffet clock is a warning only. Nothing is charged for staying over.

## Trays and pots

`/containers` (E69, every venue, part of the stock plan feature): what goes out with food and must come home. Each branch lists its kinds with how many it has and the deposit for each. A loan says who, since when, back by when and what is held. The deposit is an ordinary deposit in payments, referenced by the loan, so the drawer and books need nothing of their own; taking it needs `payments.take`, giving it back `payments.refund` (or a manager's PIN) and only when everything is home. Returns are only added. What does not come back stays counted as away and its money stays held: ring it up on a bill and pay with that deposit at the till. A branch is reminded each morning of what is past its day. Open: names and numbers of borrowers are not yet covered by the privacy export and erasure; no message is sent to the borrower; a deposit cannot be given back in part.

## With a server in the venue

- Everything used during service works at the venue without internet (`two-servers.test.ts`).
- Franchise terms, fees, the central kitchen's items and places for a day are set in the cloud.
- The hotel system needs a connection. A posting it did not take stays on the room page to send again or type in.
- A meal plan spent on two servers while apart can go below zero.

## Quotations sent to clients

`Send to client` on a catering event sends a link: by email (the shared sender of `platform/mail`, set up under purchasing's sending settings) or by WhatsApp or SMS (inbox text `quotation`). Only ways that are connected are offered. Email is queued and sent by `segments.send_quotes` on the server that holds the account, so a venue server can queue it. The link holds its own secret. The client can accept only the newest version and only while it is valid; their name is kept on the event and staff get a notice.

## Money that comes back

- **Catering:** a buyer correction moves the event's invoice to the new one. A credit note with no money given back comes off what the client owes. Money given back is owed, and can be taken, again.
- **Hotel:** what a package paid is billed to the hotel, also when given back: it never goes to the room. A charge the hotel refused and that was then refunded is marked "Given back, not sent".
- **Beach:** once the whole bill of a sunbed or pass is given back, the booking can be cancelled.

## Many branches

`/head-office` (cloud only, permission `segments.groups`):

- **Branch groups**, and "make area manager": the manager's role in every branch of the group, roles elsewhere kept.
- **Price changes** from a date for chosen branches. On the day they become fixed price rules (`segments.rollouts`, every 15 minutes); taking one back archives them. Two running changes may not touch the same dish in the same branch.
- **Franchise visits:** a list of questions the company can change (endpoint only; no screen to edit it yet), ticked per visit; the score is the share ticked.
- **Stock of all branches:** value, count losses, waste and what each branch has of each ingredient.

## Package limits and passes

A package can leave dishes out, cap one bill, be good only between two times, and give a child its own rate (the person at the till says how many are children: hotel systems do not). Paying from it needs the same approval as charging the room. Online prices include every charge. A pass shows the name of what was bought, so an adult's and a child's are told apart. `spotItemIds` lists what is sold only by booking, for guest menus to leave off.

## Private events and catering

The same events, quotations and invoices at two addresses. **Catering** (`/catering`, catering venues, the catering part of a plan) is work away from the venue. **Private events** (`/private-events`, every venue, the reservations part of a plan) are parties in the venue's own rooms: a room or floor area is held for a day and times, once at a time. `event.at_venue` says which; each address sees only its own. A quotation already sent stays readable whatever the plan.

## A store room of its own

A branch of kind `store` sells nothing and is what outlets draw from. A transfer it sends is received at once: no one confirms. The outlet's side is written by the server that runs the outlet, so with a server in the venue it happens when the transfer arrives there. Between two outlets the receiver still confirms.

## Open

- No real hotel system and no real scale. `setHotelSystem` and `setScale` are where they plug in.
- Without a hotel system, the till's own "Room charge" button still records a free-text note that the rooms page does not list.
- Catering takes no ingredients out of stock, and its pick list holds dishes and hired things, not ingredients.
- Internal orders do not move stock; use a stock transfer.
- Nothing is printed on a label printer: cup labels are a browser print page.

## Demo businesses

`pnpm seed` makes the restaurant as before. `pnpm seed cafe`, `hotel`, `bakery` or `nightclub` makes a small business of that kind with its own sign-in (`<kind>@example.com`, "demo password"). `MF_SHOTS_EMAIL` makes `pnpm shots` look at one of them.

## Testing

`*.test.ts` in the module, `apps/api/test/inquiry-to-books.test.ts`, `e2e/segments.spec.ts`.

## Private events asked for online

Switched on per branch on `/private-events`; the booking page then links to `/events/<branch>`. A guest gives day, time, number of people, a room or the whole venue, name, mobile, and optionally email and a note. It becomes an ordinary private-event enquiry (the room is not held until the team agrees) and the team is told; they answer with the usual quotation. A client who accepted the quotation can pay the rest of its deposit by the venue's own payment company: the money is recorded as held and invoiced on the event at once (method "Paid online"), and the team is told. Money that cannot be invoiced (the event changed meanwhile) stays held and the team is told. Three unanswered requests per phone.

Open: the request is not linked from the venue's `/v/<name>` page; nothing is sent to the guest until the team sends the quotation; online deposit tried with the practice gateway only, and the tax agent should confirm the invoice on receipt.

