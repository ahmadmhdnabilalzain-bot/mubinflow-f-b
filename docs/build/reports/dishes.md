# Report: Dish Library (package `dishes`)

## 1. Branch and last commit

`claude/dishes`, with `claude/stage-4` up to `6e30087` merged in. The final commit will be named here once the checks have finished. Not merged to `main`: that is the lead's step.

## 2. What a user can now do

- Open **Menu, Dish library**, search 511 dishes and drinks in English or Arabic (spelling mistakes are forgiven) or browse by course, choose several, set prices and add them all.
- Get both names, a description, allergens, diets, pork and alcohol marks, calories, prep time, a drawing and a starter recipe, joined to their own ingredients.
- Check and correct allergens and calories. Without the tick the items cannot be published.
- Get the sizes, milk, extras, spice level, doneness and "without" that venues offer, in both languages and each with its recipe; leave any out, change the prices.
- Add coffee, tea, juice, mocktails, soft drinks and shisha flavours. Beer, wine, spirits, cocktails and shisha appear only with a licensed branch and are sold only there.
- See a photo, once one is fetched, replace the drawing by itself overnight, with the credit on guest screens when the licence asks for it. Delivery apps get no drawing.
- Take a photo with the phone in the item page, cropped and brightened; or add many at once, matched to dishes by file name.
- Fill a single item from the library in the item editor.

## 3. Proof

**The final run is not finished.** The output below is the earlier one, on `93e33ec`, before the follow-up work.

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
| Real photos: every dish has a drawing | The picture hosts are not reachable from the build machine |
| `scripts/library-pictures.ts` never ran against the real service | Same. Tested with canned answers only |
| One database security test fails: `purchasing.order_send.link_key` is not in its list of allowed plain secrets | Not this package. It fails the same way on `claude/stage-4` without my work, so the owner of purchasing has to decide; I did not change the test |
| The phone camera was only emulated | No device here |
| Recipes, calories and Arabic wording not checked by a chef, dietitian or native proof-reader | Written as typical figures. The screen says to check them |
| A branch licensed after a dish was added stays off that item until turned on | The item keeps the branch list it was made with |
| A group the venue already had is not given option recipes | The venue's own group is never rewritten |
| The item editor's picker adds no recipe and no options | Both are added from the library page |
| One square crop, not one per delivery app | Screens crop the square further |
| Calories have no confirmation flag of their own, and do not follow a changed recipe | They share "checked" with allergens |
| No photos on the printed menu, so no credit there | The printed menu shows none |

`demo.test.ts` takes over the one minute asked for on this machine; it did before my change too.

## 5. Decisions made without asking

- A menu belongs to the brand, so adding dishes and bulk photos needs the permission in every branch, as the catalogue does. This was a gap in the first version.
- Suggested option prices are only suggestions; tap water is free of the store room; a dim photo is brightened, and the one as taken is kept.
- Nothing with a licence that needs a credit goes to a delivery app, because the app cannot show it.

## 6. Changes outside the module

New: `packages/dish-library`, `apps/api/src/modules/library`, `contracts/src/library`, migrations `2600` and `2601`, pages `menu-library` and `menu-photos`, `features/library`, `scripts/library-pictures.ts`.

Changed elsewhere: catalog (`addLibraryItem`, `libraryItems`, `lockMenus`, `listGroups`, `saveGroup`, `assertMenuChangeAllowed`, `drawnItems`, `setItemPicture` exported; `MenuPicture.drawing`; `creditToShow`; the picture field takes a photo), stock (`saveIngredient`, `saveRecipe` exported), channels (no drawings or credit photos to apps, new problem `picture_needs_credit`), guest ordering (`pictureCredit` on items, shown to guests), `docs/CHECKLIST.md` (my rows), demo, `deploy/Dockerfile`, package config.

## 7. For the lead

- Fix or list `purchasing.order_send.link_key` before this goes to `main`: CI will fail on it.
- Allow `api.openverse.org` and the hosts its results point to (often `live.staticflickr.com` and `upload.wikimedia.org`), run the script, and look at every picture before committing it.
