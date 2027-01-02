# Setup, imports and practise mode

The guide for a new venue (`/setup`), files from other systems (`/setup/imports`), going live, the old till beside this
one (`/setup/old-till`) and practise mode (`/pos/practice`).

## What it does

| Part | Rule |
| --- | --- |
| Guide | Ten steps with a few questions each. Nothing is kept only on the screen: a step is done when the thing exists (tables, a live menu, people with a PIN), or when somebody confirms or skips it (`setup.mark`). |
| Needed before selling | Only the charges (confirmed by a person) and a live menu. Everything else can wait. |
| Sample menu | Per venue type, no alcohol or shisha without the licence. Saved as a draft through the menu import. Publishing confirms the allergens listed on the screen. Thrown away as a whole. |
| Imports | Menu, suppliers, ingredients with opening stock, recipes, guests, gift cards, points, staff. Checking runs the same code and rolls it back. Each row stands alone, except a dish's recipe: all its rows or none. |
| Undo | `setup.import_change` keeps what was made or changed. What was used since (stock moved, card spent, points spent, guest visited, recipe edited) stays and is named. |
| Go live | Refused while something needed is missing or somebody is practising. |

## Practise mode (lives in `ordering`)

- A training shift (`ordering.training`) belongs to a person and a branch, needs `ordering.practice` (a manager's PIN can
  stand in) and ends by itself after 12 hours.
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
- Imported staff are users with a PIN in the branch. Undo switches them off. Nobody becomes an owner through a file.
- Import rows are limited to 2,000 a time.

## With a server in the venue

- Setup's tables are `'up'` with a `branch_id`. The guide, imports, practise mode and the old till work there offline.
- An import is undone on the server that has its branch.
- Two servers importing the same list while apart can make doubles, as typing them in twice would.

## Open

- Column matching knows general headings and the Loyverse item file. The export files of Foodics, Sapaad and Petpooja
  could not be read from here, and no file of any of the four was tried.
- No videos or in-app training beyond practise mode.
- Loyalty points brought over are booked by the ledger as a loyalty cost of the day, not against opening balances.
- Staff files for payroll and rota are not imported (only the people who sign in).
