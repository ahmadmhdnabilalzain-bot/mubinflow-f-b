# Dish Library

511 well-known dishes and drinks that UAE venues sell. A company picks some, sets prices, and gets menu items with both names, a description, allergens, calories, a picture, sizes and extras, and a starter recipe. Request 2 in `docs/PLAN.md`.

## How it works

| Part | Place |
| --- | --- |
| The dishes, their ingredients, search, matching, drawings | `packages/dish-library` (data and pure rules; its test checks every entry) |
| Search, review, adding, pictures | `apps/api/src/modules/library` |
| The library page, adding own photos, the picker in the item editor | `apps/web/src/pages/console/menu-library`, `menu-photos`, `features/library` |

- **A dish is a recipe plus words.** Allergens, vegetarian and vegan, pork, alcohol, tags and calories are worked out from the recipe, so they cannot disagree with it. Only claims a recipe cannot show (spicy, healthy) are written on the dish. Gluten free and dairy free are never claimed: a shared kitchen cannot promise them.
- **A person confirms.** Items are added unconfirmed unless the box "I have checked…" is ticked, so a menu cannot be published, and a published menu refuses them.
- **Recipes never guess.** An ingredient with the same name and unit is used. Something similar is asked about. Anything else is made new, with the library's yield and allergens. Tap water is left out. Grams against pieces asks for the weight of one piece.
- **Adding twice adds nothing.** The item remembers its entry (`catalog.item.library_key`); entries the brand has are shown as "On your list".
- Items are written by catalog's own rules (`addLibraryItem`), so prices need `catalog.manage_prices` and recipes `stock.recipes` (new ingredients also `stock.manage`).
- **A menu belongs to the brand.** Adding dishes and giving several items photos needs the permission in every branch (`wholeCompany`), which also keeps a franchisee's own people out.

## Sizes, extras and "without"

`groupsOf(dish)` suggests them: sizes (coffee, tea, juice, pizza, spirit measures), milk, sugar, spice level, doneness, extras, shisha head, and "without onion" and the like. Each option has its own recipe (more of the dish, something added or left out), so stock and allergens follow. Dishes with the same group key share one group in the venue's menu (`library.option_group`). The person may leave groups out and set the prices; afterwards they are ordinary menu options. A group the venue already has keeps its own prices.

## Alcohol and shisha

Shown and added only when a branch is licensed (never in Sharjah). The item is not sold in branches without the licence, and shisha carries its minimum age. Alcohol takes the ID check from the serving rules.

## Pictures

- Every entry without a fetched photo has a drawing of what it is (68 shapes in the dish's colours, `art.ts` and `art-of.ts`).
- `node scripts/library-pictures.ts` fetches openly licensed photos from Openverse into `packages/dish-library/pictures`, with licence, source and credit. Only CC0 and public domain unless `--allow-by` is given. Look at each picture before committing it. **It has never run against the real service.**
- Once a night (`library.fresh_pictures`) items that still show a library drawing get the library's newest picture. A picture a person chose is never touched.
- A licence that asks for a credit shows it on the guest's dish sheet and in a list under the guest menu (`creditToShow`). The printed menu has no dish photos.
- Delivery apps get neither drawings nor photos that need a credit.
- A company stores each picture once (`library.picture_file`).
- **Own photos:** "Take a photo" on a phone, or "Add photos" for many at once, matched to dishes by file name. They are cropped square around the dish and brightened if dim; the one as taken can be had back.

## With a server in the venue

The library is in the program, so it works without a connection. Both sides can take the same dish while apart; both items are kept, and one has to be archived.

## Open

- No real photos yet (see above).
- The recipes, calories and Arabic wording are typical figures written for this library, not checked by a dietitian, a chef or a native proof-reader.
- A branch licensed after a dish was added stays off that item until someone turns it on.
- A group the venue made itself, or one that existed before, is not given option recipes.
- The picker in the item editor fills the item but adds no recipe and no options.
- One square crop, not one per delivery app.
