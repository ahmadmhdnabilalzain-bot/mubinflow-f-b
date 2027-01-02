# Dish Library (module `library`, migrations 2600-2649)

Request 2 in `docs/PLAN.md`: pick "Margherita" and get names in both languages, description, allergens, a starter recipe and a picture.

- At least 300 dishes and drinks that UAE venues really sell: Emirati, Levantine, Gulf, Egyptian, Iranian, Turkish, Indian, Pakistani,
  Filipino, Italian, American, Japanese, Chinese, Thai, café, bakery, desserts, juices, mocktails, cocktails, shisha flavours.
- Each: English name and a natural Arabic one, other spellings for the search, course, typical allergens (the fourteen used in the catalog),
  diets that do not contradict them (catalog refuses that), contains pork or alcohol, a starter recipe in grams and ml with usual
  trimming loss, usual preparation time, and calories worked out from the recipe. Calories and allergens are a starting point a person must
  confirm before publishing: that is the law's wish and the screen says so.
- The data is a file in the repository with a test that checks every entry, not rows in each company's tables.
- Adding: search while typing, in both languages, with mistakes forgiven. Choose several at once, set prices in one go. Recipes join
  the venue's own ingredients by name and ask where it is unsure.
- Pictures: the slot, licence and source of each picture, and its kind (`own`, `licensed`, `ai`) are part of the entry. AI pictures never go
  to delivery apps. The picture hosts are not reachable from here, so build and test with drawn placeholders, one clean plate
  or glass per course, and a script `scripts/library-pictures.ts` that fetches openly licensed pictures with their credit later. Do not look for a
  way around the network limits.
