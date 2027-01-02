# Report: Dish Library (package `dishes`)

## 1. Branch and last commit

`claude/dishes`. Code ends at `6a168b7f`, with `claude/stage-4` up to `1bb8a1b2` merged in; this report is the commit after it. Not merged to `main`: that is the lead's step.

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

Run on `6a168b7f`.

```
$ pnpm lint
Checked 1793 files. No fixes applied.
$ pnpm typecheck          (no errors)
$ pnpm db:types && git status --short      (no diff)
$ npx vitest run
 Test Files  239 passed (239)
      Tests  2194 passed (2194)
$ pnpm build
✓ built in 5.23s
$ pnpm e2e --trace off
  2 failed
  168 passed (10.6m)
$ bash deploy/test.sh mubinflow:test      (image built from deploy/Dockerfile)
All good
```

**Not green:** the two browser failures are `identity.spec.ts:175` (two-step sign-in) and `ordering.spec.ts:184` (two elements match "Wanted at"). Neither is this package's code, and both fail the same way on `claude/stage-4` at `1bb8a1b2` without it (6 failures in 6 runs there).

The library pages were looked at with the demo restaurant, in English and Arabic, on a desktop and a phone, and pass the accessibility and width check in `e2e/library.spec.ts`.

## 4. Not done

| Item | Why |
| --- | --- |
| Real photos: every dish has a drawing | The picture hosts are not reachable from the build machine |
| `scripts/library-pictures.ts` never ran against the real service | Same. Tested with canned answers only |
| Two browser tests fail (see Proof) | Not this package; not changed |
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

Changed elsewhere: catalog (`addLibraryItem`, `libraryItems`, `lockMenus`, `listGroups`, `saveGroup`, `assertMenuChangeAllowed`, `drawnItems`, `setItemPicture` exported; `MenuPicture.drawing`; `creditToShow`; the picture field takes a photo), stock (`saveIngredient`, `saveRecipe` exported), channels (no drawings or credit photos to apps, new problem `picture_needs_credit`), guest ordering (`pictureCredit` on items, shown to guests), platform files (two requests for the same small picture no longer fail), the plan lists (`menu/photos`), `docs/CHECKLIST.md` (my rows), demo, `deploy/Dockerfile`, package config.

## 7. For the lead

- The two browser tests above need their owners (identity, ordering) before this goes to `main`.
- `e2e/setup.spec.ts` "a new café" failed now and then in one run because a toast and its screen-reader copy both match "Sara was added.".
- Allow `api.openverse.org` and the hosts its results point to (often `live.staticflickr.com` and `upload.wikimedia.org`), run the script, and look at every picture before committing it.

## 8. Follow-on: kitchen package (7.6.9 to 7.6.11)

Recipe cards, dishes timed to end together, and bag checks with labels. Each is off until switched on under Settings, Order rules; the demo restaurant has them on. Described in `docs/modules/ordering.md`. Migrations `1230`, `1231`.

Run on `ebee3e42` (`claude/stage-4` up to `9196f05d` merged in), all green:

```
$ pnpm lint, pnpm typecheck      (clean)
$ pnpm db:types && git status    (no diff)
$ npx vitest run
 Test Files  262 passed (262)
      Tests  2333 passed (2333)
$ pnpm build                     (ok)
$ pnpm e2e --trace off
  203 passed (11.7m)
$ bash deploy/test.sh mubinflow:test
All good
```

Not done: no label printer was tried; timing lines up one ticket, not two stations; the cloud kitchen pack keeps its own packing screen.
