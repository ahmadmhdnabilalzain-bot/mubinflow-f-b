# Catalog

Menus, sections, items, sizes and options, set menus, prices per channel and branch, happy hour, pictures, and what is sold out. The Dish Library (`docs/modules/library.md`) copies ready dishes into it.

## How it works

- An item exists once. A menu places it in sections, for some or all branches, channels and times.
- A menu is a draft until published. Publishing is refused while something the law asks for is missing (`packages/uae-rules/src/menu.ts`): an Arabic name, allergens, calories where they are due. A live menu is checked again with each change.
- `resolveLines` turns what somebody wants into names, prices and allergens, on the server. Nobody sends a price.
- `takePortions` is called once for each line when it is ordered. It locks the countdown, so only one of two waiters sells the last portion. `returnPortions` gives back what was cancelled before it was made.
- Stock says "out" into `catalog.stock_never`, people say it into `catalog.availability`. Neither undoes the other.
- Every change of a usual price is kept in `catalog.price_change`.
- Each picture says where it came from. `menuPictures` tells it, and AI pictures are not for delivery apps.

- A price can belong to branches, channels, times, floor areas and guest groups (`price_rule`). The till asks for the prices of the order's table and guest.
- Offers that depend on the order (buy some get some, a package per head, coupons) are `catalog.promotion`. `domain/promotions.ts` works out what comes off; ordering writes it as a line discount whenever an order changes, and never after money was taken. A discount a person gave on a dish keeps offers off it.
- A guest has one code box: it takes a coupon of the menu or the code from a slip (`ordering/application/offers.ts`). A dish never carries both; the larger discount stays.
- What changes during service: an allergen added to a dish reaches open lines (`catalog.allergens_changed`); an offer that is ended or changed still holds for what was ordered while it was on (`since`, `ended_at`, `replaced_by`).
- Publishing keeps a version (`menu_version`). "What changed" and going back compare with it. Changes to a live menu show to guests at once: a version is the way back, not a draft.
- Several items are changed together, now or on a day (`planned_change`, made by the cloud).
- A menu can be pasted as text (`packages/core/src/menu-text.ts`) and is then checked like a spreadsheet.
- Price history tells of every price a guest could have paid: the usual price, extras, surcharges in set menus, and offers and branch or channel prices with where they hold (`application/price-history.ts`). A change planned ahead carries the name of whoever planned it. A dish has one planned price for a day: a newer one takes the older out of whatever change held it, and the screen says which.
- A timed offer is counted from the price that holds in that place without it. A guest group's discount is not part of that base, so two discounts never add up.

## With a server in the venue

- Menus and prices can be changed on both sides. The later change of a record wins, and the other version is shown to the owner.
- What is sold out belongs to the server in charge of the branch. It also brings dishes back when their time is over.
- Delivery apps are served by the cloud, which learns of sold-out dishes through `sync.rows_arrived` for `catalog.availability` and `catalog.stock_never`, not through `catalog.availability_changed`.

## Open

- Allergens of an item are typed in. `allergensOf` of the stock module can fill them from the recipe.
- Reading a PDF or a photo directly waits for a text-recognition service. Copying its text in works today.
- Caps on an offer are counted per server: a venue server without internet cannot see what other branches gave.
- Pictures per channel and the photo library are the dishes package's.

## Suggestions (upsell prompts)

The owner chooses up to six dishes to offer after a dish or a category (Menu, Suggestions); a dish's own rule wins over its category's. Nothing is offered until then. `SellableItem.upsellIds` carries them; the till and order screen show at most three that can be sold now, are not on the order, and hold nothing the guest or table is allergic to (`features/ordering/suggest.ts`).

## Menu languages

Menu, Menu languages. English and Arabic are on the item; Russian, Hindi, Urdu, Tagalog and Chinese are rows of `catalog.translation`, each remembering the English it was made from. A guest sees one only when a person approved it and the English is still the same; otherwise English. The owner chooses which languages guests can pick. Texts are typed, imported from a spreadsheet, or drafted by a translating service (`Translator`, `setTranslator`); without an account a stand-in marks the text and is refused in production. A draft never overwrites what a person wrote.

Allergens, diets and warnings never come from a service: they are a fixed list on the guest page (`fixed-words.json`), shown with the English beside them. **No native speaker has checked that list.** The page around the menu stays English.

## Prices as UAE menus write them

- **Market price** (`item.market_price`, `day_price` per branch and business day): typed on the till until set on the Sold out screen; guests are told to ask. Offers and percentages come off the day's figure; a fixed price rule never replaces it.
- **Per 100 g** is a way of showing and typing; the price is stored per kilogram. A **minimum number** and **per person** are on the item.
- A box of 3 or 6 is a "choice" group with a limit and a highest quantity per option. A happy hour can leave dishes out (`price_rule.exclude_item_ids`).
- **How a branch writes its menu** (setting `catalog.menu_style`, card on Menus): price format, letter signs with one legend, a note at the foot. Alcohol and pork cannot be switched off (`packages/core/src/menu-style.ts`).
- Descriptions can be proposed from the recipe in a style for the kind of venue (library module). Starter menus are written that way (setup module).

- A new venue's starter menu comes with library recipes and **example purchase prices** (`stock.example_price`, `dish-library/src/example-prices.ts`), so each dish shows a cost at once, marked as an example. Only the screen of dish costs reads them; the first real price of an ingredient replaces its example.

Not built: brunch with several package tiers or a second child age band (segments' buffet holds one adult and one child price), and a change of shisha head from the session board (a dish in the starter menu covers ringing it up).

## Pictures made by a computer

Menu, Pictures by computer; off until switched on. An image model (fal.ai or Google, chosen per company; keys, limit and cost from `platform/ai`) offers 2 to 4 proposals for a dish, or for the whole menu at once, in one house style (`domain/house-style.ts`, versioned). It is queued (`platform.ai_job`, cloud only) and each call is made outside any transaction; a batch is refused whole if it would pass the month's limit. A venue's own photo can be improved (background and light); taking the result off brings the original back. Proposals are private files until a person approves the one they see; approving makes a public copy with origin `ai` and records provider, model, style and source. The guest page says it was made by a computer, and channels never send it to a delivery app. An improved photo is treated the same, because a model redraws it. Nothing is drawn by code.

### What needs an account

| What | Without it |
| --- | --- |
| A service that makes pictures (`setImageMaker`) | A stand-in writes "PRACTICE PICTURE"; refused in production |
| A translating service (`setTranslator`) | People type or import translations |

## The menu follows the stock

Off until a branch switches it on (the sold-out screen, or the stock step of setup).

- **Stock works out, catalog decides.** `stock.levels_changed` (inside stock) leads to `stock.portions_changed`: portions that can still be made of the dishes and options that use what changed. Catalog keeps that in `catalog.stock_state` (each server its own) and judges it with its own settings: reserve, packaging, hide or sold out, ask first, never follow.
- **Choices.** An option that swaps an ingredient (oat drink for milk) keeps the dish while it can be poured; the choices beside it that change nothing go with the milk. A must-choose group or set step with nothing left takes the dish or set.
- **Figures that cannot be trusted** (never delivered or counted, or below zero) limit nothing; a count is asked for. More than five dishes going at once are asked about first.
- **A person wins.** What is switched off by hand is never switched on. "We do have it" holds until the next delivery or count (`availability.have_it_since`).
- **The last portion** is taken when ordered (`takePortions`), so of two orders one is refused.
- **Bottles and cans:** a dish without a recipe and with exactly the name of something counted in pieces gets a one-line recipe.
- When and why a dish went and came is kept in `catalog.stock_outage`, for the lost-sales figures later.

Limits: a larger size is not stopped by itself when only it cannot be made; lines typed but not yet sent are not counted; guest phones ask every 6 seconds.

## What a branch may change

- Head office (`catalog.manage_prices` for the whole company, in the cloud) sets per branch a price band and whether dishes may be taken off.
- The branch changes them at Menu, This branch. A branch price replaces the company price before offers are taken off, and is held inside today's band, so narrowing it or moving the company price needs no cleaning up.
- `sellableMenu` and the printed menu both apply it. A hidden dish counts only while head office still allows hiding.

## What real menus ask for (docs/research/08)

- A section has a line under its title, a layout (list, one price grid with sizes as columns, or a frame), extras told once ("Add: Syrup 7"), a wide picture with the dishes' names and one dish shown big. `catalog.section`, shown by `application/section-style.ts`.
- A dish has its number, how many it serves, "New" until a day, served from a time or a day, country, kind and ABV of a drink, protein, raw, and "discounts not applicable" (`application/dish-facts.ts`). Saving without a field leaves it as it was.
- Served from: before that time or day the dish is sold out for ordering, and says from when instead of "sold out" on guests' phones.
- No discounts: price rules skip it (a branch's or area's standing price of its own still holds), so do offers, codes, rewards and leftovers. A discount on the whole order passes over it. Giving a dish away free (a manager's comp) still works. The mark is copied to the order line, so a later change moves no money on an open bill.
- An option group can be written on the menu ("Double +25").
- The menu style has a highlighted sentence and "English and Arabic together" for phones. The sentence about fees and VAT comes from the branch's real charges (`packages/core/src/menu-layout.ts`).
- Pictures: `/print/menu-picture/:menu` draws one section as a square or a tall picture in the browser, with the venue's own photos.
- Before publishing, `domain/name-hints.ts` tells of one name on two dishes (loudest where their allergens differ), a name that is another dish's, likely misspellings, two spellings and numbers used twice. Hints only.
- The thirteen menus are built as made-up data in `e2e/support/owner-menus.ts` and checked by `e2e/owner-menus.spec.ts`.

- A section may have headings inside it (`subgroups`), and the menu style may name a third language, whose approved names are written beside the others.

Open: the looks, which are the design phase's.

