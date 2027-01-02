# Report: setup wizard, imports and practise mode

## 1. Branch and commit

`claude/setup`. All checks below ran on `d922a45`, which has `claude/stage-2` at `01e52dd` merged in. Only this report
was added after it.

## 2. What a user can now do

- **Setup guide** (`/setup`): ten steps with a few questions each, left and taken up at any time. It says what is still
  missing before the first sale. Tables, kitchen and bar screens and people with a PIN are made from the guide.
- **Sample menu** for the venue type: taken as a draft, published after confirming the allergen warnings, or thrown away.
- **Imports** (`/setup/imports`) of menu, suppliers, ingredients with opening stock, recipes, guests, gift card balances,
  loyalty points and staff: column matching, a check that names each problem by row, and undo of the whole import.
- **Practise mode** (`/pos/practice`): orders, bills and payments that make no tax invoice, money, stock or report entry,
  marked on the till, kitchen and bill.
- **Go live** with a checklist, and the **old till beside this one**, day by day with the difference.

## 3. Proof

```
pnpm lint        Checked 1026 files in 689ms. No fixes applied.
pnpm typecheck   exit 0, no output
pnpm db:types    Database is up to date / Wrote apps/api/src/platform/db-types.ts   (no diff)
npx vitest run   Test Files  90 passed (90)
                 Tests  827 passed (827)
pnpm build       ✓ built in 873ms
pnpm e2e --trace off    82 passed (5.3m)
```

Pages were looked at with `pnpm shots` on the seeded demo: desktop and phone, English and Arabic.

## 4. Not done

- **Ready column matches for Foodics, Sapaad and Petpooja:** not done. Their help pages are blocked from this session
  and search results did not show their headings. Nothing was guessed for them.
- **Loyverse:** only the item file's headings that search results showed (Handle, SKU, Name, Category, Default price).
  **No file from any of the four systems was ever tried.**
- **Modifiers and options in the menu import:** not done. The existing menu import has no option columns, so options are
  added by hand. The sample menus have none.
- **Opening hours:** not asked or filled in by the guide.
- **Emirate, venue type, inside a hotel, alcohol and shisha licences:** asked at sign-up and changed under Settings,
  Company. The guide does not ask them again.
- **Printer, drawer and card terminal:** the guide only links to the screens page. That is the devices package.
- **Training videos and in-app lessons:** not done. Practise mode only.
- **Staff files for payroll and rota** are not imported, only the people who sign in.
- **Points brought over** are booked as a loyalty cost of the day, not against opening balances.
- Imports take 2,000 rows at a time. A file that large was not timed.
- Undoing a recipe that did not exist before leaves the dish with an empty recipe.
- `demo.test.ts` takes more than a minute here. It did before this package (87 s without my step, 82 s with it).

## 5. Changes outside `setup`

**Ordering** (practise mode lives here): `application/practice.ts`, migration `2450`, column `guest_order.practice`,
table `ordering.training`, permission `ordering.practice`, endpoints `practice`, `startPractice`, `stopPractice`,
`practice` on Order, OrderSummary, Ticket and Bill. All ordering events go through `announce()`.
Exports: `practiceStatus(ctx)`, `hasPractised(ctx)`, `listStations(ctx)`.

**Payments:** a practice bill writes no money (`takePayment`, `startCard`); online payment and rewards are refused;
`PayView.practice`. The pay page needs no shift for practice.

**Ledger:** books `guests.credit_changed` with `opening: true` (new optional field) against opening balances.

**Small exports added**
- catalog: `importItems(ctx, request, written?)`, `getItem`, `updateItem`, `setItemStatus`, `createMenu`, `listMenus`,
  `publishMenu`, `setMenuStatus`
- stock: `importRows(ctx, rows, written?)`, `takeBackOpening(ctx, ingredientId, opened)`, `usedInRecipes(ctx, id)`,
  `saveIngredient`, `saveLevel`, `getRecipe`, `saveRecipe`; re-import after an undo puts opening stock in again
- guests: `importGuests(ctx, input, written?)`, `takeBackImportedGuest(ctx, id, before)`,
  `bringOverGiftCard(ctx, card)`, `takeBackGiftCard(ctx, accountId)`, `adjustLoyalty`
- identity: `createUser`, `updateUser`, `listUsers`, `listDevices`, `markSetupComplete(ctx)`
- purchasing: `listSuppliers`, `saveSupplier`. tax: `feeSettings`, `salesByDay(ctx, from, to)`.
  compliance: `storedAnswers`

**Shared and screens:** `modules.ts`, contracts `index/events/permissions`, the POS layout (practice banner), POS header,
tables, pay and bill pages, kitchen ticket card, a card on the home page, error texts in `ordering`, `payments`,
`guests` and `ledger`, and `demo/setup.ts`.

## 6. For the lead and other packages

- **Owner reports and anything else that reads `ordering` tables must leave out `practice` orders.**
- **Printers and delivery apps:** nothing is announced for practice orders, so event handlers never see them. Code that
  reads tickets or orders directly must check `practice`.
- The audit's B3 stands: gift cards sold at the till are a separate matter; this package books only cards brought over.
- Needs a person: one real export file from each of Foodics, Sapaad, Loyverse and Petpooja to check the column matching.
- Decide whether practice should be limited once a branch has gone live. Today a manager can still start it, it is
  logged, and it ends after 12 hours.
