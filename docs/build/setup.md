# Setup wizard and imports (module `setup`, migrations 2450-2499)

Checklist 7.25, requests 21 and 20 in `docs/PLAN.md`, and its section 4 "Setup".

- After sign-up, a guided setup somebody finishes who has never seen the system: a few questions per step, each with a good default,
  leave and come back at any time, skip what can wait. It shows what is still missing before the first sale.
- Name, emirate, type of venue, inside a hotel or not, licence and tax number. From that the system fills in fees and VAT, roles,
  rooms and tables, kitchen stations, licence calendar, food safety checks, opening hours. Use each module's exports; most have a
  `setUp…` already. Running it twice harms nothing.
- A sample menu per venue type that can be taken, changed or thrown away as a whole.
- Imports with column matching, a preview that names each problem by row, and undo of a whole import: menu with options (exists, see
  `menu-import`), recipes, suppliers, ingredients with opening stock, guests, gift card balances, loyalty points, staff.
  Ready column matches for the export files of Foodics, Sapaad, Loyverse and Petpooja where their format is publicly documented.
  Say in the report which were never tried with a real file.
- Practise mode: a clearly marked training shift whose orders, bills and stock never reach invoices, ledger, stock or reports.
  First find out where in ordering and tax it can be stopped once, safely. A law rule applies: a practice bill must not look like a tax invoice.
- Go-live checklist, and running beside the old till: enter its daily total and see the difference.
