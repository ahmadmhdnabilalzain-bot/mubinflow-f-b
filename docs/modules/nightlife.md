# Nightlife

Bars, lounges and nightclubs. Screens: `/pos/door`, `/pos/bar` (dark by default), `/pos/vip`, `/pos/shisha`, `/pos/cloakroom`, and in the back office Nights and events (`/nights`) and Night settings.

## How it works

- **A night** is an event with date, doors, capacity, cover, drink credit and costs. It is published only when compliance says the permits for its show (`entertainment`), its one-off event (`special`) and its tickets are held. A change of date, name or show takes it back to draft. An Abu Dhabi show and a Dubai one-off event with a show also wait for the performers (passport sealed). No ticket is sold on a draft night. Shisha seats can be capped by zone.
- **The door** admits, takes back in, lets out and refuses. Headcount is the sum of an append-only log, and one lock per night keeps capacity and wristbands right with several doors. The trading day decides which night is "tonight", so 2 a.m. belongs to the night before.
- **Every charge is a normal bill.** Cover, tickets and a minimum spend shortfall are open-price menu items named in Night settings (no kitchen station), so tax, invoices, till and books treat them like any sale.
- **Drink credit** of a paid cover or ticket is an amount discount on a bill, capped to its drink lines.
- **Bar tabs** are orders. A card hold is its own small interface (`CardHold`): staff pre-authorise on their terminal and type the code, or a practice one in development.
- **A walk-out** is invoiced in full with its full VAT, because it was served. The hold is taken as a card payment; the rest goes on account as a debt. It is then collected (cash or card) or written off by a manager to "Bills never paid (bad debts)". The invoice never changes.
- **A wrong walk-out bill** is corrected like any other, by a credit note (from the invoice, or a refund at the till). The debt comes down by what the note takes off the account, in the same step; what the card already paid is owed back. A debt already collected or written off is closed and its bill stays as it is. It is corrected on the server of the venue.
- **VAT relief** on a written-off debt is off by default. When the owner chooses it, write-offs are listed with the first day (six months after the supply) and whether the guest was told. Nothing changes a VAT return: the accountant enters the claim. Source and confidence are in `uae-rules/bad-debt.ts` (secondary summaries only; the FTA pages could not be opened).
- **Bottle packages** are set menus the owner marks. Stock is taken per bottle and mixer by their recipes, and the price counts towards a minimum spend. The rest of a bottle is kept from the tab or table.
- **The dishes charges are sold as** (entry, top-up, deposit kept) make themselves, on a staff-only menu, the first time somebody who plans nights opens Night settings.
- **Shisha deposit:** a payments deposit. Returning it needs the refund permission or a manager's PIN. Keeping it is an invoiced sale, VAT included, paid from the deposit.
- **VIP tables** are shown on the floor plan (never mirrored) and as a list.
- The door can be set to refuse anyone new without an ID logged.
- **Comps** are free lines within a manager's nightly money limit. **Tokens** are counted per manager per night.
- **Shisha** sessions stay within the seats typed from the permit. Coal rounds and time limits raise notices.
- **Profit of a night** is net sales of the trading day less performer fee, promotion and commissions. The cost of drinks and food is not taken off.
- **Following the bill:** ordering calls `onOrderChanged` inside the transaction that changed an order. Nightlife uses it (`application/follow.ts`) so that a charged top-up is only what is still missing (a top-up taken off by a manager can be charged again), and entry credit goes back to the wristband when what it paid for is given free or cancelled. Nothing changes once money was taken for the line.
- **Entry credit counts towards a minimum spend**: the guest paid it at the door. A comp does not: a table under its minimum still pays the minimum.
- **A VIP deposit** is taken on the booking and offered first on that table's bill (`referToDeposits` in payments). A walk-out uses it before the card.
- **Lost answers:** actions that add something keep their key until answered (`once` in `useAction`), so a second tap adds nothing.
- **Ordinary bookings with a minimum** have a `vip_booking` row without a night (`application/booked.ts`), so they are charged by the same code.
- **A shisha session** can be tied to a bill and shows whether the pipe is on it. Ending one that is not tells the manager.
- **Unpaid covers** of people already inside show on the shift screen and in the night's report.
- **A drink token** is one drink: a line of one, priced up to the Night settings limit (AED 100 to start), never a package. Bottles go through a manager's comp and its money limit.
- **A cover with drink credit needs a wristband number** at the door: the credit is found by it.

- **Online tickets** (`/tickets/<branch>`): a published ticketed night can have kinds of ticket with a price and places. A buyer's places are held for 35 minutes on an ordinary bill with a pay-by time, and come back if unpaid. The door code is worked out from the ticket (nothing that opens the door is stored) and typed or scanned into the door's search box. Giving the whole price back on the invoice voids the ticket. A branch with its own server cannot sell online, as with other online payments.
- **Minimum spend at the till:** no money is taken for a table short of its minimum until the difference is charged or a manager lets it go with a reason. Bookings with a minimum are held to the same.
- **Given away:** comps, tokens, staff discounts and prices brought down count against one nightly limit per person who allowed them.
- **Closing:** card holds typed by hand show as unconfirmed, with notices saying what to take or release. Tabs from last night are settled, carried over or written off before a drawer closes. At night venues, money taken after closing into last night's open shift belongs to that night.

- **Valet** (`/pos/valet`): a car gets a number and a plate, and the guest a link (`/car/<branch>/<token>`, shown as a code) with "Bring my car". The door staff are told. A car can be tied to a bill, where the till sees it and can ask for it. The guest's bill page does not link to it yet, and parking is not charged.

- **Crowd:** the licence's number in Night settings caps every night; the door warns managers at nine tenths and shows when the open bills name more people than were counted in.
- **Promoters:** listed, came and spent (VIP tables, cover charges, bills on or paid with their guests' wristbands). Bills opened without a wristband cannot be traced.

- **Bottles on the way:** each bottle package sold is taken from the bar (scanning its barcode where the menu has one) and confirmed on the table, with names. The night report lists what did not arrive, also bottles taken off the bill after leaving the bar. A run starts for every package sent on a bill, also by "Same again" or from the order screen. The table itself is not scanned, and bottles added as single dishes are not followed.

- **Last orders** (E95): the till already refuses alcohol after the licence's last hour (compliance). Night settings say how long before that the floor is told; the bar screen then lists the open bills still to tell, and remembers who told each. Guests' own phones are not told.

- **Safe way home** (E96): Night settings take the number of the venue's taxi or driver service. The pay screen offers it on a bill with alcohol, and the guest's car page shows it. Guest or cashier can leave the car overnight: it stays on the valet's list, and is asked for again the next day. No taxi company is connected, so nothing is booked by itself, and the guest's bill page does not show it.

- **Cloakroom by code** (E97): a ticket has a code the guest photographs (`/coat/<branch>/<token>`, their number and whether it was handed back) and the hook or shelf it is on. One box finds it by number, wristband, hook, or the code read by a scanner.

## Decisions

- Entry age comes from `doorAge` in uae-rules: 21 everywhere. Ras Al Khaimah's reported 18 only when the owner ticks it.
- Alcohol and shisha hours, licences and Sharjah are enforced by compliance through ordering, not repeated here.
- Performer fees and promoter rates are hidden from people without "plan nights" or "reports".
- Ladies' night, happy hour and a drink price for one night are the menu's price rules, which take a first and last date.

## With a server in the venue

All tables are `'up'` with a branch. The door, bar, tables, cloakroom and shisha work without internet (`two-servers.test.ts`). Online payment does not, as everywhere.

## Open

- No card hold through a payment company. `setCardHold` is the place for a connected terminal.
- A debt collected after it was written off has no screen; the accountant books it.
- No bottle presentation, no printed tickets or tokens.
- Online tickets: a guest cannot cancel by themselves, and nothing is sent to their phone (the page with the code is what they keep). A called-off night's tickets are refunded one by one from their invoices.
- No age prompt when alcohol is added on the order screen.
