# Dish Library

480 well-known dishes and drinks that UAE venues sell. A company picks some, sets prices, and gets menu items with both names, a description, allergens, calories, a picture and a starter recipe. Request 2 in `docs/PLAN.md`.

## How it works

| Part | Place |
| --- | --- |
| The dishes, their ingredients, search, matching, drawings | `packages/dish-library` (data and pure rules; its test checks every entry) |
| Search, review, adding, pictures | `apps/api/src/modules/library` |
| The library page and the picker in the item editor | `apps/web/src/pages/console/menu-library`, `features/library` |

- **A dish is a recipe plus words.** Allergens, vegetarian and vegan, pork, alcohol, tags and calories are worked out from the recipe, so they cannot disagree with it. Only claims a recipe cannot show (spicy, healthy) are written on the dish. Gluten free and dairy free are never claimed: a shared kitchen cannot promise them.
- **A person confirms.** Items are added unconfirmed unless the box "I have checked…" is ticked, so a menu cannot be published, and a published menu refuses them.
- **Recipes never guess.** An ingredient with the same name and unit is used. Something similar is asked about. Anything else is made new, with the library's yield and allergens. Tap water is left out. Grams against pieces asks for the weight of one piece.
- **Adding twice adds nothing.** The item remembers its entry (`catalog.item.library_key`); entries the brand has are shown as "On your list".
- Items are written by catalog's own rules (`addLibraryItem`), so prices need `catalog.manage_prices` and recipes `stock.recipes` (new ingredients also `stock.manage`).
- A company stores each picture once (`library.picture_file`). Drawings have the file origin `library_illustration`, and `menuPictures` says `drawing: true`: **delivery apps should not be sent those.**

## Photos

Every entry has a drawing of its course. `node scripts/library-pictures.ts` fetches openly licensed photos from Openverse into `packages/dish-library/pictures`, with licence, source and credit. Only CC0 and public domain unless `--allow-by` is given. Look at each picture before committing it. **It has never run against the real service.**

## With a server in the venue

The library is in the program, so it works without a connection. Both sides can take the same dish while apart; both items are kept, and one has to be archived.

## Open

- No real photos yet (see above).
- Photos fetched later do not replace the drawings on items added earlier.
- The recipes, calories and Arabic wording are typical figures written for this library, not checked by a dietitian, a chef or a native proof-reader.
- Dishes come without sizes, extras or "no onion" options.
- Before `--allow-by` photos are used, guest screens and printed menus need to show the credit.
