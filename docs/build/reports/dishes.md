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

## 9. Follow-on: one Arabic across the product, and pictures from image models only

**Arabic.** `GLOSSARY.md` has an Arabic word list; `apps/web/src/shared/i18n/words.test.ts` fails on a word decided against, a missing shadda, Arabic-Indic digits, left-over English and a counted word without its forms. All `ar.json` files follow it. The looks pass was stopped by the lead before it began; visuals have a phase of their own.

**Pictures.** The drawn dish art is gone (migration 3040 takes it off existing items); a dish without a photo shows its name alone. Menu, Pictures by computer: fal.ai or Google (Nano Banana) through `platform/ai` for keys, limit and cost; one versioned house style; 2 to 4 proposals a dish or a whole menu at once; cost shown first; a venue's own photo can be improved and got back; nothing reaches guests unapproved; delivery apps never get a made picture. `scripts/library-make-pictures.ts` fills the shared library once. How to try with the owner's key: `docs/modules/library.md`.

**Not done or not proven.** No call has reached fal.ai or Google: request shapes come from their client libraries (@fal-ai/client 1.11, @google/genai 3.12), and fal model names and parameters are the likeliest thing to need a correction. The library holds no picture until the seller runs the script. Venue servers do not hold the seller's library pictures themselves.

**For the owner to decide.** An improved own photo is treated as a made picture (marked for guests, kept from delivery apps) because a model redraws every pixel. Say if an "improved" photo should count as a photo.

**Words for a native speaker.** Happy hour «ساعة التخفيضات»; "single-use item" «مستلزم يُستعمل مرة واحدة»; «حساب» for both a table's bill and a customer account; kitchen "fire" «أرسل … للتحضير»; room charges «قيود الغرف»; catering «التموين»; "Regulars today" «زوار اليوم»; «رقم الضيف» for a regular's number; rider «المندوب» against driver «السائق»; supplier payments «سداد المورّدين»; chargebacks «اعتراضات البطاقات».

**Changes outside the module:** `platform/ai/ask.ts` (`aiWorkKind`, `queueAiWork`), `platform/config.ts` (`MF_AI_PRACTICE_PICTURE`), the connections page and its reader (pictures can now be connected), locales of every module.

## 10. Follow-on: menus that read like UAE menus (docs/research/07)

Fixed on the way: a per-kg price unmarked on the phone, weighed lines printed as bare grams, a set step of several dishes impossible from a phone. Built: market price, per 100 g, minimum number, per person, boxes with repeats, happy-hour exclusions, sizes side by side, per-branch price format, signs, legend and note, description styles with a proposal from the recipe, starter menus with descriptions. Migrations 3170 and 3171.

Not done: brunch package tiers and child bands; shisha head change on the session board; the menu board does not use the branch's writing style. The Arabic of starter-menu descriptions and signs needs a native reader.

## 11. Follow-on: library gaps, example food cost, pork marks

31 dishes and drinks added from the study's venue lists (`dishes/uae-menus.ts`); starter menus now carry recipes and show food cost at once (migration 3172); library ingredients from pork are marked so recipe marks catch them.

**Not proven:** the example purchase prices are estimates I wrote, not researched with any supplier; they are labelled so on screen and never reach accounts or sale cost. The new recipes are typical ones, not checked by a chef. Boxes and whole cakes are not in the library (it holds one portion).

## 12. Follow-on: what the owner's thirteen menus need (docs/research/08)

Built (migrations 3330 to 3332), in the words of the research table: one price grid per section with empty places; extras told once; a line under a section title; framed group and one dish shown big; country, kind and ABV line; serves how many; "New" until a date; "from 5 pm" and "from a day" in words, and not orderable before; dish numbers, found by the till's search; "discounts not applicable", obeyed by price rules, offers, codes, rewards, leftovers and manual discounts; the fee and VAT sentence from the branch's real charges; 850/kg; section picture with names; English and Arabic together on phones; square and tall pictures of a section; extras written on the dish ("Double +25"); protein; raw-food warning; highlighted sentence; name hints before publishing. Module notes: `docs/modules/catalog.md`.

Proof: `e2e/owner-menus.spec.ts` builds each of the 13 structures with made-up data and reads it on the phone in English and Arabic and on paper, and covers the pictures and the hints; `apps/api/test/menu-facts.test.ts` covers the money and ordering rules. Guest page 85,082 bytes of 88,000 when measured before the last merge; the full run's weight test checks the final build.

Decided without asking: a manager can still give away a "no discounts" dish that went wrong; prepaid passes and minimum-spend repricing are not treated as discounts; a branch's or area's standing price still applies to such a dish. To get the guest page under its limit (stage-5 had it at 94,354), the receipt, shared bill, payment link and kiosk payment now load when asked for.

Not done: a third language shown beside the names (a translation still replaces the English); sub-groups inside one section; a raw or chilli icon (letters and words only); the till shows "sold out" rather than "from 17:00" for a dish not served yet; the demo restaurant does not show these yet. Looks are for the design phase. The new Arabic wording needs a native reader.

Full run on `d5702a2a6` (stage-5 `ac9886e11` joined): types, lint and build clean; unit and database tests 4,217 passed, 3 failed, 1 skipped; browser tests 551 passed, 4 failed. All 7 failures happen the same way on `ac9886e11` without this branch, and are not fixed here: `guestaccount/guest-account.test.ts` (2, bookings come back empty), `shared/i18n/texts.test.ts` (`ordering: already_came_back`, `note_needed` have no words), `e2e/food-law` (alcohol report heading not found), `e2e/publicpage` (2, booking link not shown), `e2e/tax.spec` (36 px sideways scroll on a phone). So this work is not "done" in the sense of CLAUDE.md until stage-5 is green.

Then stage-5 `fc271147b` was joined (`611f69534`): lint, types (no errors) and build; unit and database tests 2 of 575 files failed (`devices.test.ts` 3 kitchen-paper allergy tests, `operator/plan-lists` "decided for every endpoint"); the affected browser journeys (owner menus, menu shapes, guest weight, guest rest, guest ordering, food law, public page, tax) 52 passed, 3 failed (`food-law` alcohol report, `guest-rest` pay-only in Arabic, `publicpage` in Arabic). The same 7 fail on `fc271147b` without this branch. The whole browser suite was not run again after this merge.
