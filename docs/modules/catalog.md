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

## With a server in the venue

- Menus and prices can be changed on both sides. The later change of a record wins, and the other version is shown to the owner.
- What is sold out belongs to the server in charge of the branch. It also brings dishes back when their time is over.
- Delivery apps are served by the cloud, which learns of sold-out dishes through `sync.rows_arrived` for `catalog.availability` and `catalog.stock_block`, not through `catalog.availability_changed`.

## Open

- Allergens of an item are typed in. `allergensOf` of the stock module can fill them from the recipe.
- Promotions (buy one get one, coupons), price lists per group of guests, menu versions to go back to, reading a menu from a photo.

## Suggestions (upsell prompts)

The owner chooses up to six dishes to offer after a dish or a category (Menu, Suggestions); a dish's own rule wins over its category's. Nothing is offered until then. `SellableItem.upsellIds` carries them; the till and order screen show at most three that can be sold now, are not on the order, and hold nothing the guest or table is allergic to (`features/ordering/suggest.ts`).

## Menu languages

Menu, Menu languages. English and Arabic are on the item; Russian, Hindi, Urdu, Tagalog and Chinese are rows of `catalog.translation`, each remembering the English it was made from. A guest sees one only when a person approved it and the English is still the same; otherwise English. The owner chooses which languages guests can pick. Texts are typed, imported from a spreadsheet, or drafted by a translating service (`Translator`, `setTranslator`); without an account a stand-in marks the text and is refused in production. A draft never overwrites what a person wrote.

Allergens, diets and warnings never come from a service: they are a fixed list on the guest page (`fixed-words.json`), shown with the English beside them. **No native speaker has checked that list.** The page around the menu stays English.

## Pictures made by a computer

Menu, Pictures by computer; off until switched on. Only for a dish with no picture or a library drawing: a photo a person chose, or a fetched one, keeps it out. A made picture is a private file until a person approves the one they see; approving makes a public copy with origin `ai`. The guest page says it was made by a computer, and channels never send it to a delivery app. The service is `ImageMaker` (`setImageMaker`).

### What needs an account

| What | Without it |
| --- | --- |
| A service that makes pictures (`setImageMaker`) | A stand-in writes "PRACTICE PICTURE"; refused in production |
| A translating service (`setTranslator`) | People type or import translations |

