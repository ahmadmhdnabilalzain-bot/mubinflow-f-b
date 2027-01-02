# Ordering

Orders, kitchen tickets, checks and split bills. Screens: tables and order taking (`/pos`), kitchen (`/pos/kitchen`), pickup (`/pickup`), order history, stations and order rules.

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

## Decisions

- A booked or walk-in party that sits down gets an order. If the host marks them gone (`reservations.left`) and nothing was ordered, it is cancelled; otherwise it stays until paid.
- Every table is `'up'` and has a `branch_id`. Only the server in charge of a branch changes its orders (`branch_elsewhere` otherwise), so a venue works the whole evening without internet.
- The order number is not unique in the database. A replaced venue server can hand in late orders with numbers already given out.
- A guest who asks to be forgotten is taken off their orders. While an order is open the allergens stay, as nobody's. Closed orders lose them.
- The log does not name guests, because it cannot be erased.

## For other modules

- `applyPayment(ctx, checkId, payment, { roundingFils?, buyer? })` and `placeGuestOrder(ctx, input)`, both from `index.ts`. Both must run on the server in charge of the branch.
- A table QR code is turned into `tableId` with floor's `tableByQrToken`.
- Printer routing is on the station as data.

## Testing

`ordering.test.ts`, `two-servers.test.ts` (an evening offline), `domain/*.test.ts`, `e2e/ordering.spec.ts`.

## Open

- No printing: tickets and bills are data and a browser print page.
- No training mode, upsell prompts or voice.
- A bill cannot be reopened after it is paid. Corrections belong to payments and tax.
- A guest is attached under "More" (needs `guests.find`), by a reservation or by a guest order. Loyalty redemption at the bill belongs to payments.
