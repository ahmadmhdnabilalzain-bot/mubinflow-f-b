# Catalog

Menus, sections, items, sizes and options, set menus, prices per channel and branch, happy hour, pictures, and what is sold out. The Dish Library (`docs/modules/library.md`) copies ready dishes into it.

## How it works

- An item exists once. A menu places it in sections, for some or all branches, channels and times.
- A menu is a draft until published. Publishing is refused while something the law asks for is missing (`packages/uae-rules/src/menu.ts`): an Arabic name, allergens, calories where they are due. A live menu is checked again with each change.
- `resolveLines` turns what somebody wants into names, prices and allergens, on the server. Nobody sends a price.
- `takePortions` is called once for each line when it is ordered. It locks the countdown, so only one of two waiters sells the last portion. `returnPortions` gives back what was cancelled before it was made.
- Stock says "out" into `catalog.stock_block`, people say it into `catalog.availability`. Neither undoes the other.
- Every change of a usual price is kept in `catalog.price_change`.
- Each picture says where it came from. `menuPictures` tells it, and AI pictures are not for delivery apps.

- A price can belong to branches, channels, times, floor areas and guest groups (`price_rule`). The till asks for the prices of the order's table and guest.
- Offers that depend on the order (buy some get some, a package per head, coupons) are `catalog.promotion`. `domain/promotions.ts` works out what comes off; ordering writes it as a line discount whenever an order changes, and never after money was taken. A discount a person gave on a dish keeps offers off it.
- Publishing keeps a version (`menu_version`). "What changed" and going back compare with it. Changes to a live menu show to guests at once: a version is the way back, not a draft.
- Several items are changed together, now or on a day (`planned_change`, made by the cloud).
- A menu can be pasted as text (`packages/core/src/menu-text.ts`) and is then checked like a spreadsheet.

## With a server in the venue

- Menus and prices can be changed on both sides. The later change of a record wins, and the other version is shown to the owner.
- What is sold out belongs to the server in charge of the branch. It also brings dishes back when their time is over.
- Delivery apps are served by the cloud, which learns of sold-out dishes through `sync.rows_arrived` for `catalog.availability` and `catalog.stock_block`, not through `catalog.availability_changed`.

## Open

- Allergens of an item are typed in. `allergensOf` of the stock module can fill them from the recipe.
- Reading a PDF or a photo directly waits for a text-recognition service. Copying its text in works today.
- Caps on an offer are counted per server: a venue server without internet cannot see what other branches gave.
- Pictures per channel and the photo library are the dishes package's.
