# Ordering

Orders, kitchen tickets, checks and split bills. Screens: tables and order taking (`/pos`), kitchen (`/pos/kitchen`), pickup (`/pickup`), order history, stations and order rules. Guests order from their own phones: the code on the table (`/t/:code`), the online shop (`/order/:branch`), a kiosk (`/kiosk`) and receipts by link (`/receipt/:token`). Staff set that up under Settings, Guest ordering.

## What it does

| Part | Rule |
| --- | --- |
| Order | One open order per table: opening it twice gives the same one. The number is short and starts again each business day. The fee profile is stored when it opens. |
| Lines | Changed freely until sent. After that only cancelled, with permission or a manager's PIN, a reason and "was it made". Nothing is deleted. |
| Countdowns | `takePortions` when ordered, `returnPortions` when dropped before it was made. |
| Allergies | A line with an allergen of the guest stops until a person confirms. The confirmation is logged and printed on the ticket. |
| Discounts | Limits per role, approval above them. |
| Checks | By seat, item, equal parts or amount. Every fils is accounted for. |
| Payment | `applyPayment` locks the check, refuses more than is open, and issues the invoice with the last payment. The same `paymentId` counts once; sent again it returns the invoice's id. |
| Guest orders | `placeGuestOrder` sends food to the kitchen at once. Only lines that need an ID check (alcohol, shisha) wait for staff, or everything when the branch asks for it. Notes are kept with their writer. |
| Alcohol and shisha | `application/serving.ts` asks compliance when a line is added and again when it is sent: licence, hours, dry days, never outside the premises. The error `serve_<reason>` names the items. Nobody can wave it through, so there is no approval for it. |
| Kitchen | Stations, tickets per station and course, bump, recall, expeditor view, late marks. One station makes everything until more are set up. |

## Guests' phones

| Part | Rule |
| --- | --- |
| Visit | Scanning starts a session in its own cookie: 4 hours at a table, 3 in the shop, 15 minutes at a kiosk. At a table it ends when the bill is paid. |
| Sending | Straight to the kitchen and onto the table's one bill. Staff accept only lines that need an ID, or everything if the branch or shop asks for it. |
| What a guest sees | The table's lines with the names guests gave, the totals, their own notes. No staff names, costs, stock counts, phone numbers or other tables. |
| Per area | Look only, order, or order and pay. |
| Calls | Call a waiter, bill in cash or by card. One open call of each kind per table, shown on the tables screen. |
| Paying | All, my dishes, a share or an amount, with a tip, through `payments.startOnlinePayment`. |
| Known guest | A code sent to a mobile brings allergies and wishes. 3 codes per page and per number and 100 per branch in an hour; the manager is told when the 100th goes. |
| Shop | Pick-up or delivery, now or later, areas with fee and smallest order, opening hours, pause. No alcohol or shisha. |
| Venue server | The cloud passes a guest's requests to the venue. While the venue is away the page shows the menu and asks to order with staff. On the venue's Wi-Fi it answers by itself. |

### A photographed table code

Sending never waits for a waiter, so by default nothing stops a photo of a code except: the session is short and ends with the bill, each phone and table has limits, the card's code can be replaced, and staff are told when a phone orders at a table nobody had opened. The owner can add one of two checks: staff open the table first, or a four-digit code of the day on the table (5 wrong tries per page, 40 per table per day). Location checks were left out: indoors they fail and guests refuse them.

### Decisions

- The guests' pages are their own small app (`apps/web/guest.html`, `pages/guest/order`): types only from the contracts, no router or query library, system fonts. About 90 kB gzipped, most of it React.
- A guest's order on a table a waiter opened but took nothing for gets channel `table_qr`. Every guest's line is marked `from_guest`.
- The delivery fee is a bill line that is never sent to the kitchen and carries no service charge or municipality fee.
- The page asks every 6 seconds for what changed: guests have no live socket.

## Decisions

- A booked or walk-in party that sits down gets an order. If the host marks them gone (`reservations.left`) and nothing was ordered, it is cancelled; otherwise it stays until paid.
- Every table is `'up'` and has a `branch_id`. Only the server in charge of a branch changes its orders (`branch_elsewhere` otherwise), so a venue works the whole evening without internet.
- The order number is not unique in the database. A replaced venue server can hand in late orders with numbers already given out.
- A guest who asks to be forgotten is taken off their orders. While an order is open the allergens stay, as nobody's. Closed orders lose them.
- The log does not name guests, because it cannot be erased.

## For other modules

- `setGuestCodeSender(services, sender)` is where the inbox plugs in real messages. Without one, a production server offers no codes.
- `applyPayment(ctx, checkId, payment, { roundingFils?, buyer? })` and `placeGuestOrder(ctx, input)`, both from `index.ts`. Both must run on the server in charge of the branch.
- A table QR code is turned into `tableId` with floor's `tableByQrToken`.
- Printer routing is on the station as data.

## Testing

`ordering.test.ts`, `two-servers.test.ts` (an evening offline), `domain/*.test.ts`, `e2e/ordering.spec.ts`. Guests: `guest.test.ts`, `test/scan-to-books.test.ts`, `e2e/guest-ordering.spec.ts`.

## Open

- Codes are not sent anywhere yet (no real sender).
- The shop cannot require payment before the kitchen starts; guests pay after ordering or on collection.
- Weighed and open-priced dishes are ordered with staff.
- No courses, seats or split by guest on the phone; no rating after the meal.

- No printing: tickets and bills are data and a browser print page.
- No training mode, upsell prompts or voice.
- A bill cannot be reopened after it is paid. Corrections belong to payments and tax.
- A guest is attached under "More" (needs `guests.find`), by a reservation or by a guest order. Loyalty redemption at the bill belongs to payments.

## Live topics and speed

- `ordering` is announced for every change to an order or ticket. The waiters' box of guests' calls listens to
  `ordering.calls` only, announced with a call, an answer to it, the guest settings and the shop: announce both when
  you add something the box shows.
- The kitchen screen reads the 20 tickets finished last, not everything finished lately.
