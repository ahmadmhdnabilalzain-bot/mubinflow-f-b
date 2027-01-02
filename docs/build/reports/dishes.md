# Report: Dish Library (package `dishes`)

## 1. Branch and last commit

`claude/dishes`. Code and tests end at `93e33ec`; this report is the commit after it. `claude/stage-2` up to `01e52dd` is merged in. Not merged to `main`: that is the lead's step.

## 2. What a user can now do

- Open **Menu, Dish library**, search 480 dishes and drinks in English or Arabic (spelling mistakes are forgiven) or browse by course.
- Choose several, set prices (one by one, or one price for the rest), pick the menu and section, and add them all.
- Get both names, a description, allergens, diets, pork and alcohol marks, calories, prep time, a picture and a starter recipe.
- Check and correct allergens and calories before adding, and tick that they were checked. Without the tick the items cannot be published, and a published menu refuses them.
- Have recipes join their own ingredients by name, be asked where it is unsure, and get the missing ones made.
- Fill a single item from the library in the item editor ("Pick from the dish library").

## 3. Proof

Run on `93e33ec`.

```
$ pnpm lint
Checked 1026 files in 536ms. No fixes applied.
$ pnpm typecheck
> tsc -p packages/core && tsc -p packages/contracts && tsc -p packages/uae-rules && tsc -p packages/dish-library && tsc -p apps/api && tsc -p apps/web && tsc -p .
(no errors)
$ pnpm db:types && git status --short
Database is up to date
Wrote apps/api/src/platform/db-types.ts
(no diff)
$ npx vitest run
 Test Files  89 passed (89)
      Tests  1314 passed (1314)
$ pnpm build
✓ built in 702ms
$ pnpm e2e --trace off
  82 passed (5.1m)
$ bash deploy/test.sh mubinflow:test      (image built from deploy/Dockerfile)
  ok: updated, and the data is still there
All good
```

The library pages were looked at with the demo restaurant, in English and Arabic, on a desktop and a phone, and pass the accessibility and width check in `e2e/library.spec.ts`. `apps/api/test/library-to-books.test.ts` follows one library dish through delivery and sale to the trial balance, to the fil.

## 4. Not done

| Item | Why |
| --- | --- |
| Real photos. Every dish has a drawing of its course | The picture hosts are not reachable from the build machine |
| `scripts/library-pictures.ts` was never run against the real service | Same. It is tested with canned answers only |
| Photos fetched later do not replace drawings on items added before | Not built |
| Credit line for CC BY photos on guest screens and printed menus | Other modules' screens. The script takes only CC0 and public domain unless `--allow-by` |
| Recipes, calories and Arabic wording not checked by a chef, dietitian or native proof-reader | Written as typical figures. The screen says to check them |
| Library dishes come without sizes, extras or "no onion" | Not asked for |
| The item editor's picker fills the item but adds no recipe | Recipes are added from the library page |
| Calories have no confirmation flag of their own | They share "checked" with allergens; the hint on the item page now says so |

`demo.test.ts` takes about 70 s on this machine, over the one minute asked for. It took 71.6 s without my change and 70.5 s with it.

## 5. Changes outside the module

New: `packages/dish-library` (a workspace package, no outside dependency), `apps/api/src/modules/library`, `contracts/src/library`, migration `2600_library_pictures.sql`, `pages/console/menu-library`, `features/library`, `scripts/library-pictures.ts`.

Exports added for the library to use:

```ts
// catalog/index.ts
addLibraryItem(ctx, libraryKey: string, values: ItemValues, place: LibraryPlace | null): Promise<string>
libraryItems(ctx, brandId: string): Promise<Map<string /* library key */, string /* item id */>>
lockMenus(ctx)
// LibraryPlace = { menuId, sectionId } | { menuId, name, nameAr }
// stock/index.ts
saveIngredient(ctx, id: string, input: IngredientInput): Promise<Ingredient>
saveRecipe(ctx, kind: RecipeKind, id: string, input): Promise<RecipeDetail>
```

Changed in other places:

- Catalog: `MenuPicture` has a new field `drawing`; `sectionFor` in `import.ts` is exported.
- Catalog screens: `PictureField` takes `onLibrary`; the item, item list and menu builder pages lead to the library; four texts (the confirmation hint now mentions calories).
- Demo: four library dishes (`demo/library.ts`).
- Config: `typecheck` script, `apps/api/package.json`, `pnpm-lock.yaml`, one `COPY` line in `deploy/Dockerfile`, `modules.ts`, contracts `index.ts`.
- Docs: `docs/modules/library.md`, one line in `catalog.md`.

## 6. For the lead and other modules

- **Delivery apps (channels):** do not send pictures where `menuPictures` says `drawing: true`.
- **Photos:** allow `api.openverse.org` and the hosts its results point to (often `live.staticflickr.com` and `upload.wikimedia.org`), run the script, and look at every picture before committing it.
- **Before using CC BY photos:** someone has to show the credit on guest screens and printed menus.
