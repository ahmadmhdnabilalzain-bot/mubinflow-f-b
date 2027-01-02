# Report: setup wizard, imports and practise mode

## 1. Branch and commit

`claude/setup`. The checks below ran on `8d19e712`. Only this report was added after it. `claude/stage-4` had moved on
again by the time they finished, and those newer commits are not merged here.

## 2. What a user can now do

- **Setup guide** (`/setup`): steps that fit the venue type, including opening hours, sample menu or dish library, venue
  packs, night items, team, screens and printers with a test print, and a practice sale to finish. Then go live, and
  compare each day with the old till.
- **Imports** (`/setup/imports`): menu with sizes, choices and extras; suppliers; ingredients with opening stock;
  recipes; guests; gift cards; points; staff with staff files and pay. Checked first, shown with prices, undone as a
  whole. A live menu takes new dishes once their allergens are confirmed. Columns that are not brought in are named.
- **Practise mode**: sells nothing. Once the venue sells it lasts 2 hours on one screen and the owner is told. Real
  money and value are refused on that screen. Practice orders leave the kitchen when it ends.
- **Help on every page of the menu**, English and Arabic, shown the first time and behind the "?" after that.
- **A new owner with no menu** can take dishes from the library straight onto a new one.

Opening a restaurant from the sign-up form to going live, with twelve dishes and one practice sale, takes **44 taps, 24
typed fields and 7 screens** (`e2e/opening.spec.ts`, which fails if it grows past 50 taps or 25 fields). At an assumed
6 seconds a tap, 20 a field and 45 a screen that is **about 18 minutes**. It has not been timed with a person.

## 3. Proof

```
pnpm lint        Checked 1861 files. No fixes applied.
pnpm typecheck   exit 0
pnpm db:types    exit 0
npx vitest run   Tests  1 failed | 2282 passed (2283)
pnpm build       exit 0
pnpm e2e --trace off    1 failed, 194 passed (11.1m)
```

The two failures are timing flakes in code this package did not write:

- `stock/decisions.test.ts` ("asks the owner when a recipe and an ingredient were changed on both sides"): passed 3 of
  3 runs alone, and in the full run one commit earlier.
- `e2e/ordering.spec.ts:184`: `getByText(/^Wanted at /)` sometimes finds two elements. Passed 2 of 3 runs alone.

No new `pnpm shots` of the seeded demo were taken. Help and the till were looked at in browser test screenshots, and the
journeys check accessibility and phone width.

## 4. Not done

- **Ready column matches for Foodics, Sapaad, Loyverse and Petpooja:** only general headings and what search results
  showed of the Loyverse item file. No file of any of the four was tried.
- **Guests' table codes** are a link from the tables step to the guest ordering settings and the table cards.
- **The practice sale** ends in a bill marked PRACTICE. There is no receipt, because no money is taken.
- **Shared names and PINs** are refused by the guide and the staff import only. The People page still allows them:
  other packages' tests create such people, and the rule is identity's to make. `assertTellApart` is exported for it.
- **Sign-up still asks no phone number** (audit 2, day 5). The dish library still shows shisha dishes to a café with no
  permit; adding one was not tried.
- A "Variant" column is named as not brought in; it is not read as sizes.
- No videos. Loyalty points brought over are booked as a cost of the day. Imports take 2,000 rows and that size was not
  timed.

## 5. Changes outside `setup`

- **core:** `plainDecimal(text)`.
- **contracts:** `priceFils?` on both import result rows; `setupApi.addPerson`, `makeDoorItems`; `practice` on orders,
  tickets, bills, pay view and the customer screen; nightlife pages in the plan page list (the lead's list replaced it).
- **ordering:** practise mode. Exports `isPractising(ctx)`, `practiceStatus(ctx)`, `hasPractisedSale(ctx)`,
  `listStations(ctx)`, `lookOnlyWhilePractising(implement, except?)`.
- **payments:** practice bills write no money; `takable` refuses a real bill while practising; all other money routes are
  look-only while practising (settings excepted).
- **guests:** `issueValue` is refused while practising. **nightlife, segments:** look-only while practising.
- **catalog:** decimal comma in the import, price in its result and on its screen; published menu heading.
- **identity:** exports `assertTellApart(ctx, input)`. **people:** exports `saveStaff`, `addPay`, `listStaff`,
  `takeBackImportedStaff(ctx, staffId)`.
- **library screen:** offers a new menu to a brand without one.
- **Shared screens:** `shared/ui` `HelpButton`, `HelpContext` (`PageHeader` shows the button), `features/help`,
  `app/routes.tsx`, the practice banner on office pages too.
- **Tests:** `playwright.config.ts` starts journeys with help closed (`localStorage` `mf.help`), except
  `e2e/help.spec.ts`.

## 6. For the lead and other packages

- **A new page in the side menu needs help texts** in `locales/help`, or `features/help/texts.test.ts` fails.
- Anything that reads `ordering` tables must leave out `practice` orders.
- Anything new that takes money or value must be refused while practising.
- The People page should call `assertTellApart`: approvals go by PIN, and a shared one names the wrong person.
- Needs a person: one real export file from each of the four systems, and one untrained person opening a venue.

## Second round (the lead's three points)

**Done.** Identity refuses two people who cannot be told apart, on every screen that adds or changes one. Sign-up takes
an optional phone number, shown to the seller. The dish library offers no bar or shisha course without the licence.
`/print/equipment`, linked from the equipment step, says what to buy by kind of venue and what keeps selling without
power or internet, in English and Arabic; it names no model or price, because no maker's page could be opened from here,
and says that no device has been tried. Playing the setup as a cloud kitchen, a food truck and a bar in Ras Al Khaimah
led to clearer wording on the hours, kitchen and VAT lines and to spacing on the home page.

**Proof on `97a6633a`** (`claude/stage-5` with this work): lint clean, typecheck and `db:types` exit 0, vitest 2638 of
2638, build exit 0, e2e 258 of 259, image built, `deploy/test.sh` "All good". The one failing journey
(`guest-ordering.spec.ts:43`) failed every time there; newer `claude/stage-5` commits fix it and it passed after merging
them (`f326be52`), where the rest of the suite was not run again.

**Not done or for others.** The night settings say 18 applies at the door in Ras Al Khaimah while the till asks 21
before serving alcohol: both are deliberate until the circular is seen, but an owner there may wonder. A food truck's
home page still shows "Tables open now" (insights).


## Third round

**Done.** Scale labels that carry a price are read for the prefixes a venue names (7.14.9). Smallware and uniforms are
stock, with "broken" as a reason (7.14.14, done). Loyverse item and Foodics product headings match by themselves; for
every other file of the four systems no public description was reachable (7.25.3, `docs/research/05-importers.md`). The
equipment page says what to look for by interface and paper width, "not tried by us" (7.23.9). A café, a bar and a cloud
kitchen were walked in Arabic at phone size from sign-up to a paid sale and the home figures: after opening a shift from a
bill the cashier now comes back to it, "Charge to room" shows only where there are rooms, and a bar or shisha place
without the licence ticked reads why those items are missing from its sample.

**Seen and left.** The help panel takes about a third of a phone screen the first time. The day report refuses while a
drawer is still open, which it says. The guide keeps "Your business" as not done after going live, since selling does not
need it.

**Proof on `b4c2d06e`:** lint, typecheck, build clean; vitest 2782 of 2782; e2e 292 of 296, all four for one missing
text that newer `claude/stage-5` adds (they pass after merging it, `4fb402f8`). Image and `deploy/test.sh` were last run
on `8f950f39`: "All good".

## Connections (the owner's addition)

**Done.** `/settings/connections` and a guide step gather payment company, card terminal, printers, WhatsApp, SMS, phone
system, delivery apps, e-mail sender, e-invoice provider and image service: state, what it is for, who usually has the
keys, steps, who saved it and when, disconnect with what stops. "Check connection" really asks Meta (number, and message
templates with their state when the business account ID is given), sends a test message for e-mail, and a test page for
printers and terminals. `docs/CONNECT.md` is the question list for a new customer.

**Not done.** Payment companies have no check yet and their names are shown as stored: the registry on
`claude/pay-online` is not in the base; its declarations and `check()` are to be read once it is. SMS has nothing
harmless to ask. Templates are submitted in Meta's own manager, not from here. No provider for e-invoices or pictures
can be connected by a venue. Nothing was tried against a real service.

**Proof on `c3f0bd7d`:** lint, typecheck, `db:types`, build clean; vitest 2847 of 2850; e2e 312 of 312; image built;
`deploy/test.sh` "All good". The three failures are `money-days.test.ts` seeds 7, 10 and 11, which fail the same way on
`claude/stage-5` alone (`02f53024`).

## Own AI assistant, and moving over in one night (E40)

**Done.**

| What | Where |
| --- | --- |
| A restaurant's own AI assistant reaches its data over MCP, at `/api/mcp`, with an API key. The tools are the public API's calls. It changes nothing unless the key was given such a right, it never exceeds what the key's maker may do today, and every message is logged. Address and steps are on Settings, Integrations | `docs/modules/integrations.md` |
| A day on the old till beside the same day here: its report of items sold and its cash and card totals are brought in, every difference is shown, and an unmatched name is paired by a person | `/setup/old-till/:day`, `docs/modules/setup.md` |
| Connections also shows the language model, courier companies and booking sites, and says missing fields of SMS and e-mail companies in words | `/settings/connections` |

**Not done.** No real assistant was connected, and there is no sign-in without a key (OAuth). No real old till's export
was read. Dishes are compared by name, not by size or extra; cash refunds by credit note are not taken off the cash
figure. Payment companies still show no check and their names as stored.

**Outside `setup`.** `integrations`: migration `2701` (who made a key; in that module's range, because its table does
not exist yet when `24xx` runs), `serve` taken out of the v1 route handler. Exports added to `channels` and
`reservations`. A line in `every-endpoint.test.ts` for the two MCP addresses.

## Connections proof and the way to the first sale (the lead's note)

**Done.** A payment company can be checked from Connections, and a connection is "connected" once it has really done its
work: an online payment, an approved card sale, a sent message, an app order, a courier delivery, a site booking. Until a
venue is live the guide shows only what a sale still needs, then "Sell the first bill"; a step saving in the background
no longer pulls the guide away from the one just opened. A new branch starts in the first branch's emirate.

| Walked by a browser, sign-up to first paid bill | Taps | Typed or chosen answers | Estimate |
| --- | --- | --- | --- |
| Cafeteria | 13 | 6 | 5.5 min |
| Nightclub | 14 | 6 | 5.7 min |
| Hotel with three outlets | 22 | 8 | 7.9 min |

The minutes assume 6 s a tap, 20 s an answer and 45 s a new screen (`e2e/first-sale.spec.ts`). Nobody was timed. One
menu serves all outlets. E-mail is proven only by its check: nothing records sent e-mail in one place.

## Marketing assistant

**Done.** On Segments and campaigns, "Ask the assistant": one sentence, then who, what and when from the venue's own
figures; the owner approves each name and both texts; one in ten can be held back and the result is counted against
them. Migration `3190`. Details and limits: `docs/modules/guests.md`.

**Not done.** No social posts. Nothing was sent through a real account, and no real model worded a message. The weekly
"propose toward a goal" schedule of the competitor (proposals arriving by themselves) is not built: the owner asks.

## Demo and sale

**Done.** Nine demo venues (cafeteria, café, fine dining, bar, nightclub with VIP tables, hotel, bakery, cloud kitchen,
and the large restaurant), by `pnpm seed <kind>` or `pnpm seed all`, the small ones with 90 days of trade; demo
companies are marked on screen; `demo-reset` rebuilds a demo installation for the night and refuses where anything real
is. A tour per role on `/guide`, now with a manager's, and links to the guest's pages. The walk from sign-up to first
paid bill is a test for eight kinds: 5.5 to 7.9 minutes, an estimate. Migration `3240`. `docs/modules/demo.md`.

**Not done.** No button in the operator's console: making a demo runs the timed jobs at past dates, unsafe beside real
companies; it needs its own installation. The small venues do not fill every module. The guest tour is two links, not
ten steps. Guest pages and papers of a demo are not marked. Dishes show no picture.
