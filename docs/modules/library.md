# Dish Library

542 well-known dishes and drinks that UAE venues sell. A company picks some, sets prices, and gets menu items with both names, a description, allergens, calories, a photo where one exists, sizes and extras, and a starter recipe. Request 2 in `docs/PLAN.md`.

Dishes that menus in `docs/research/07-uae-menus.md` show and the library lacked are in `dishes/uae-menus.ts`: ordinary recipes written here, never a venue's own recipe or words; calories are worked out from them and are estimates to confirm. Not added: whole cakes and boxes of several portions (the library holds one portion).

## How it works

| Part | Place |
| --- | --- |
| The dishes, their ingredients, search, matching | `packages/dish-library` (data and pure rules; its test checks every entry) |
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

- **Nothing is drawn by code.** An entry without a photo has no picture, and the screens show its name alone.
- `node scripts/library-pictures.ts` fetches openly licensed photos from Openverse into `packages/dish-library/pictures`, with licence, source and credit. Only CC0 and public domain unless `--allow-by` is given. Look at each picture before committing it. **It has never run against the real service.**
- Once a night (`library.fresh_pictures`) library items without a picture get a photo that has been found since. A photo taken off by a person is not put back.
- A licence that asks for a credit shows it on the guest's dish sheet and in a list under the guest menu (`creditToShow`). The printed menu has no dish photos.
- Delivery apps get neither made pictures nor photos that need a credit.
- A company stores each picture once (`library.picture_file`).
- **Own photos:** "Take a photo" on a phone, or "Add photos" for many at once, matched to dishes by file name. They are cropped square around the dish and brightened if dim; the one as taken can be had back.

## Filling the library with made pictures

The seller does this once, on the server that holds the data of the cloud, and every venue gets the result.

```
node scripts/library-make-pictures.ts make                 # how many dishes, and the cost; makes nothing
node scripts/library-make-pictures.ts make --yes           # 20 dishes, 2 proposals each (--max, --per)
# look at .data/library-pictures/proposals/index.html
node scripts/library-make-pictures.ts approve hummus 2
node scripts/library-make-pictures.ts refuse falafel
```

Approved pictures lie in `<MF_DATA_DIR>/library-pictures` with their origin in `approved.json` (provider, model, style and its version, the exact words, when). They are not in git, and they are part of the server's data, so back them up with it. A real fetched photo wins over a made one. Copies on a menu are marked as made: guests are told, delivery apps do not get them.

## Trying it with the real fal.ai key

No call has reached a real service: the request shapes come from the official client libraries, and the tests answer as the services do (`catalog/infrastructure/image-stand-in.ts`). To try it:

1. Put these in `.env` of one working copy (never in git), with the models and today's prices from fal's own site, in US dollars a picture:

```
MF_AI_FAL_KEY=...
MF_AI_IMAGE_MODELS={"fal":"fal-ai/flux/dev"}
MF_AI_PRICES={"fal-ai/flux/dev":{"input":0,"output":0,"image":0.03},"fal-ai/flux-pro/kontext":{"input":0,"output":0,"image":0.04}}
MF_AI_SELLER_LIMIT_FILS=2000
```

The model names above are what fal's catalogue listed when this was written; check them there.

2. One dish, about two pictures: `node scripts/library-make-pictures.ts make --yes --provider fal hummus`. Open the proposals page.
3. In the app: Menu, Pictures by computer. Switch on, choose fal.ai, press "Make proposals" on one dish. For "Improve this photo", type `fal-ai/flux-pro/kontext` as the model for improving photos.
4. If a picture does not come, the dish says why. The likely differences from our assumption: a model that does not take `image_size`, `aspect_ratio` or `num_images`, or names its result differently than `images[].url`. Both are in `catalog/infrastructure/image-fal.ts`.

Google's Nano Banana is the same with `MF_AI_GEMINI_KEY` and `MF_AI_IMAGE_MODELS={"gemini":"gemini-2.5-flash-image"}`; one model both makes and improves.

## With a server in the venue

The library is in the program, so it works without a connection. Both sides can take the same dish while apart; both items are kept, and one has to be archived.

## Open

- No real photos yet (see above), and no made ones until the seller runs the script with a key.
- The seller's made pictures live on the cloud's disk. A venue server does not have them: a dish added there gets its picture from the cloud's nightly job.
- The recipes, calories and Arabic wording are typical figures written for this library, not checked by a dietitian, a chef or a native proof-reader.
- A branch licensed after a dish was added stays off that item until someone turns it on.
- A group the venue made itself, or one that existed before, is not given option recipes.
- The picker in the item editor fills the item but adds no recipe and no options.
- One square crop, not one per delivery app.

## Typical costs and prices

While choosing dishes, each shows what it typically costs to make and sells for at this kind of venue (`domain/typical.ts`). Cost: the recipe at example purchase prices, each replaced by the venue's own bill price where the ingredient is surely the same. Price: cost divided by an assumed share for the venue type and course, with VAT, rounded up to a dirham. Example prices and shares are our own estimates, not researched; screens say so, and no price is set until a person takes it.

