# Nightlife

Bars, lounges and nightclubs. Screens: `/pos/door`, `/pos/bar` (dark by default), `/pos/vip`, `/pos/shisha`, `/pos/cloakroom`, and in the back office Nights and events (`/nights`) and Night settings.

## How it works

- **A night** is an event with date, doors, capacity, cover, drink credit and costs. It is published only when compliance says the permits for its show (`entertainment`), its one-off event (`special`) and its tickets are held. A change of date, name or show takes it back to draft.
- **The door** admits, takes back in, lets out and refuses. Headcount is the sum of an append-only log, and one lock per night keeps capacity and wristbands right with several doors. The trading day decides which night is "tonight", so 2 a.m. belongs to the night before.
- **Every charge is a normal bill.** Cover, tickets and a minimum spend shortfall are open-price menu items the owner chooses in Night settings (no kitchen station), so tax, invoices, till and books treat them like any sale.
- **Drink credit** of a paid cover or ticket is an amount discount on a bill, capped to its drink lines.
- **Bar tabs** are orders. A card hold is its own small interface (`CardHold`): staff pre-authorise on their terminal and type the code, or a practice one in development. A walk-out takes the hold as a card payment, frees the table and keeps the rest open. A manager writes it off: nothing paid cancels the order (food made, not paid), part paid discounts the rest and issues the invoice for what was received.
- **Comps** are free lines within a manager's nightly money limit. **Tokens** are counted per manager per night.
- **Shisha** sessions stay within the seats typed from the permit. Coal rounds and time limits raise notices.
- **Profit of a night** is net sales of the trading day less performer fee, promotion and commissions. The cost of drinks and food is not taken off.

## Decisions

- Entry age comes from `doorAge` in uae-rules: 21 everywhere. Ras Al Khaimah's reported 18 only when the owner ticks it.
- Alcohol and shisha hours, licences and Sharjah are enforced by compliance through ordering, not repeated here.
- Performer fees and promoter rates are hidden from people without "plan nights" or "reports".
- Ladies' night and happy hour are the menu's weekly price rules.

## With a server in the venue

All tables are `'up'` with a branch. The door, bar, tables, cloakroom and shisha work without internet (`two-servers.test.ts`). Online payment does not, as everywhere.

## Open

- No card hold through a payment company. `setCardHold` is the place for a connected terminal.
- VAT on a written-off walk-out: the invoice shows only what was received. Ask a tax agent before relying on it.
- Price rules have no date range, so a one-off event cannot change drink prices, only cover and table prices.
- The VIP tables are a list, not drawn on the floor plan.
- Tokens are read out and typed; nothing prints them.
