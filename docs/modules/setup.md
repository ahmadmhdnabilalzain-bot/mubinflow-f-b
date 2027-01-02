# Setup, imports and practise mode

The guide for a new venue (`/setup`), files from other systems (`/setup/imports`), going live, the old till beside this
one (`/setup/old-till`) and practise mode (`/pos/practice`).

## What it does

| Part | Rule |
| --- | --- |
| Guide | Up to thirteen steps, only those that fit the venue type, with a few questions each. Nothing is kept only on the screen: a step is done when the thing exists (tables, a live menu, people with a PIN), or when somebody confirms or skips it (`setup.mark`). |
| Needed before selling | Only the charges (confirmed by a person) and a live menu. Everything else can wait. |
| Sample menu | Per venue type, no alcohol or shisha without the licence. Saved as a draft through the menu import. Publishing confirms the allergens listed on the screen. Thrown away as a whole. |
| Imports | Menu with sizes, choices and extras, suppliers, ingredients with opening stock, recipes, guests, gift cards, points, staff with their staff files and pay. Checking runs the same code and rolls it back. Each row stands alone, except a dish's recipe: all its rows or none. |
| Undo | `setup.import_change` keeps what was made or changed. What was used since (stock moved, card spent, points spent, guest visited, recipe edited) stays and is named. |
| Adding people | Identity refuses a name or a new PIN somebody else has, because approvals go by PIN. The guide, the People page and the staff import all go through it. |
| Go live | Refused while something needed is missing or somebody is practising. |

## Practise mode (lives in `ordering`)

- A training shift (`ordering.training`) belongs to a person, a branch and **one screen**, and needs
  `ordering.practice` (a manager's PIN can stand in). It ends by itself after 12 hours while the venue is being set
  up.
- **Once the venue sells** (it went live, or an invoice exists) practise mode is a way to sell and keep the cash, so:
  it lasts 2 hours, the owner is told when it starts (who, where, until when) and again when it ends (how many
  practice orders, for how much), and a practice bill says PRACTICE large across it, with no tax number and no QR.
- A screen that practises touches no real money or value: card and pass sales, deposits, shifts, the drawer,
  refunds and paying a real bill are refused, with the banner's "End" beside it.
- When a shift ends, its orders leave the tables and the kitchen, paid or not.
- Table QR, shop, kiosk and delivery apps never practise. Nightlife and the segment packs are look-only
  (`lookOnlyWhilePractising`), except weigh-and-sell, which only makes an order.
- An order opened during it is marked `practice` for good. **It is stopped at these places and nowhere else:** `announce()`
  in `application/practice.ts` (the only way ordering emits), `closeCheck` (no invoice), payments' `takePayment` and
  `startCard` (no money written), and the sold-out countdowns.
- Anything new that reads `ordering` tables must leave `practice` orders out.
- A real order always takes a table from a practice one. The two never mix (`practice_only`, `practice_order`).

## Decisions

- Opening stock goes in through stock's own import, so the ledger books it against opening balances. Undo posts the
  reverse.
- Gift cards keep their printed codes. Their event carries `opening: true`, and the ledger books them as owed from the
  opening balance.
- Imported staff are users with a PIN in the branch; a row with a start date also makes a staff file, and pay when a
  basic salary is given. Undo switches the sign-in off and ends the employment before it began (pay is only ever added
  to). Nobody becomes an owner through a file. Staff files are added in the cloud only.
- Import rows are limited to 2,000 a time.

## The short way to the first bill

Until a venue is live the guide shows only what stands between it and a sale (charges, menu) as buttons, then "Sell
the first bill". `e2e/first-sale.spec.ts` walks sign-up to paid bill for a cafeteria, a nightclub and a hotel with three
outlets and counts: 13 to 22 taps and 6 to 8 typed answers, an estimate of 5.5 to 8 minutes. Nobody was timed.

## Moving over in one night

`/setup/old-till` names the three moves: bring in the files, run a day on both, switch. A day opens on
`/setup/old-till/:day`, where the old till's report of items sold (CSV or Excel, columns matched by the person) and its
cash and card totals are brought in. Dishes are matched by name in either language; a name without a match is not
guessed, the person says once which dish it is (`setup.old_till_name`). Credit notes come off. Money is what invoices
took: refunds of cash by a credit note are not taken off the cash figure.

## Help on every page

`features/help` shows a few sentences and the first step on every page of the side menu, open the first time a person
comes to it on a screen and behind the "?" after that. The texts are in `locales/help`; `features/help/texts.test.ts`
fails for a new menu page without them. Setting `localStorage` `mf.help` to `off` keeps help closed on a screen; the
browser tests do, except `e2e/help.spec.ts`.

## With a server in the venue

- Setup's tables are `'up'` with a `branch_id`. The guide, imports, practise mode and the old till work there offline.
- An import is undone on the server that has its branch.
- Two servers importing the same list while apart can make doubles, as typing them in twice would.

## Open

- Column matching knows general headings and the Loyverse item file. The export files of Foodics, Sapaad and Petpooja
  could not be read from here, and no file of any of the four was tried.
- The old till's report was tried with made-up files only: no real till's export was read.
- The comparison is by dish name: sizes and extras are not compared one by one.
- No videos or in-app training beyond practise mode.
- Loyalty points brought over are booked by the ledger as a loyalty cost of the day, not against opening balances.
- The way to open was counted, not timed with a person (`e2e/opening.spec.ts`).
