# Stock and recipe costing

**Stock** (`modules/stock`): ingredients and their packs, recipes, what every dish costs, stock per branch, counts, waste, preparation, transfers between branches, the variance and menu engineering reports.

## How it works

- Stock moves between store rooms of a branch as two movements of kind `move`, batch by batch, oldest date first.
- Stock only changes by adding rows to `stock.movement`. `stock.level` is a total filled by a trigger. Mistakes are corrected with new movements.
- The weighted average speaks for: what is on the shelves, less what the new bills' own deliveries already put there, plus what earlier bills added whose delivery has not arrived yet (at most 45 days). So the order in which bills and deliveries reach the cloud does not matter (`average.test.ts`). A bill tied to no delivery is for goods already on the shelf.
- **Low stock is said twice, on purpose.** At once when an ingredient falls through its level (`announceLow`), once for each fall, one message when one sale takes several under (`stock.low`, `stock.low_several`). And each morning at 09:00 one list of everything still to order (`stock.low_list`).
- Selling deducts when lines are sent to the kitchen (`ordering.lines_sent`). The cost of each line is frozen in `stock.sale_line`. A set menu is announced as itself (part 0) and each dish in it (part 1 and up), all with the same line id.
- A recipe is saved as a new version. The current one is the highest (version, id).
- The owner chooses how a dish is costed: last bill, average of the last bills, or a moving weighted average. A delivery without a bill is costed at the delivery price.
- `allergensOf(ctx, menuItemIds)` gives the allergens from a dish's own recipe. A dish without a recipe is left out. Options are not included.
- Also for other modules: `ingredientIndex`, `stockList`, `recentUse`, `costOf`, `expectedCost`.

## With a server in the venue

- Counting, waste, preparation, receiving and recipes work at the venue without a connection.
- Bill prices (`stock.price`) reach every server. Movements, counts and logs stay with their branch.
- The weighted average is worked out only in the cloud (or by a venue that has no cloud). A venue uses the last one it got. `stock.averaged` notes which prices are in it.
- Transfers: **goods that have left are closed by the branch they go to.** It receives them, or refuses them (cancel, or receive 0), and then they go back onto the sender's books. The sender can call them back only when one server runs both branches. A request dropped while the goods were being sent counts as sent. The branch that refuses all or some of the goods gives a reason and pictures (`stock.transfer_refusal`, only added), and the sender is told. When fewer arrive than were sent, everything sent leaves "stock on the way" and what is missing is booked as a stock difference of the receiving branch.
- Changing how dishes are costed is done in the cloud.
- Each branch warns about its own expiring batches.
- **Changed twice, or entered twice** (`/stock/decide`, cloud only, `application/decisions.ts`): two recipe versions with the same number and different content, an ingredient change that sync set aside (`platform.sync_conflict`), and active ingredients with the same name. The owner chooses; choosing a recipe saves it again as the newest. Joining sets `merged_into`: each server moves what it counts under the old one to the keeper (movements of kind `join`, value moves along, so the books do not change), recipes and price lists follow (`stock.ingredients_joined`), allergens of both are kept, and late movements under the old id are posted to the keeper.

## Recalls

`compliance.blockedStock` says which batches must not be used, from rows that sync, so it also holds at a venue without internet. Blocked goods stay on the shelf (`blockedQty`) but are never cooked, eaten or sent to a branch, count as not there for the level, the order list and sold out dishes, and go back to the supplier first. "Thrown away" on the recall page takes them out as waste (`recalls.ts`). A delivery of perishable food (cold, frozen, meat, poultry, seafood, dairy) without batch code or date is kept apart under a number of its own, `D<delivery>-<line>`, so it can be held back too. Dry goods without one are not kept apart.

## Fridge alarm with money (E20)

A fridge or freezer reading outside its limit (`compliance.unit_too_warm`) tells those who see costs what is at risk, and `/stock/cold` lists what is inside, its worth, what to move first, and the readings for the inspector.

- "Inside" is the stock place the unit is said to be, chosen on that page. Not said: everything stored chilled (or frozen) in the branch.
- The throw-away time is `COLD_DISCARD` (4 hours above 5 °C, from the research) counted from the first bad reading. Readings are typed, so the page also shows the last good one. The research gives no time for a freezer, and none is shown.
- A unit leaves the page with the next reading within its limit.
- Open: temperature sensors; the demo restaurant has no warm fridge on purpose.

## Open

- A venue knows only its own movements. The cost of the newest delivery in any branch is passed to it (`stock.delivery_cost`, written in the cloud), so it values its shelves as the books do. Offline it uses what it had and its own deliveries.
- A joined ingredient keeps its history under its old id: the weighted average of the keeper does not take in bills still filed under the old one (the other costing methods do).
- Bought ingredients can be joined only with bought ones, prepared with prepared, in the same unit.

**Swaps.** An option that takes one ingredient out altogether and puts one other of the same unit in (oat drink for milk) is a swap: the new one takes the amount the dish used of the old one, sizes included. The quantity written on the option counts only for a dish that used none. Anything else on the option (another unit, a part taken out) counts as written.

**A dearer bill.** A bill line is compared with the quantity-weighted unit price of the last three bills of that ingredient. Above the set share (10% unless changed) the bill form says so before saving and a notification follows saving, naming the dishes whose food cost share at the new price is over the target. Sizes and options are not costed for this.

**Price shock** (`/stock/price-shock`, E65). For each ingredient whose newest bill of the last 30 days is above the usual by more than the "dearer bill" share: the dishes it pushed past the cost target, what they cost at the usual and at the new price, and the menu price that puts them back on target (up to 25 fils). The usual is the last three bills before those 30 days. Dishes are costed at what it costs to buy now, whatever costing method the reports use. The button is the ordinary price change (`catalog.applyPrices`, right `catalog.manage_prices`, whole company), so it is in the price history and an old screen cannot press twice. The dearer-bill message links here. Not covered: extras and set menus, and prices set for one branch, channel or time.

**Counting on a phone.** Lines follow the walking order set per branch on the count sheet (`branch_ingredient.walk_order`). A code on a pack (`stock.barcode`) leads to its line: typed, from a hand scanner, or read by the camera where the browser has `BarcodeDetector` and the page is on https (Chrome on Android; not Safari, and not a venue address on plain http). Entries are kept on the phone (`features/stock/count-outbox.ts`) and sent when the connection is back, each with its age, so it is compared with what the books held then. Not covered: opening the app with no connection at all; the sheet must already be open. The camera was never tried on a real phone.

**Recipe changes on a day.** A version carries `effective_from`; the recipe is the latest one to have started (company day, UAE date). A scheduled change is called off by a later row marked `withdrawn`, since versions are only added. Costs of past sales are already frozen and never change.

**Substitutes** (`/stock/substitutes`). A rule says what may replace an ingredient, at which ratio, in which recipes; a cook turns it on per branch. While on, sales, waste, staff meals, preparation and jobs use it (stored recipes are unchanged). The dishes' allergens are the menu's plus everything the dish is then made of, set in `catalog` in the same transaction; they are only added, and no option can take them out. Orders not yet made get them too (`stock.substitutes_changed`), and the kitchen screen, the till's and the guest's dish sheets say so. A venue server and the cloud each apply it once the rows reach them. Not covered: printed menus and cards, and dish costs on the recipes page show the usual recipe.

**A corrected price** (audit 3, fault 30). A credit with money off a stock line and nothing sent back adds a row to `stock.price_correction`. Costs are read through `stock.price_net`, and the cloud takes the correction out of the weighted average, spread over the stock on hand or over the quantity of that price, whichever is more. The nightly stock value then agrees with what the credit took off the books. Dishes already sold keep their cost.

**Below zero.** A company setting (`belowZero` with the costing rules): waste, staff meals, preparation and sending a transfer may take more than the books hold (default, flagged to count) or are refused. Sales are never refused.

**A bill entered late.** A bill dated before today, and the newest by date for an ingredient, costs again what was sold since its date, with the method in use. The difference is a row in `stock.recost`, which the dish report and job costs add; the sale is not rewritten and the books follow from the nightly stock value. Not covered: dishes made from a prepared item whose ingredient got the bill, other branches than the bill's, and at a venue with "moving average" the average is the last one the cloud sent.

**Open bottles.** With a full and an empty weight on the ingredient, the count sheet takes what an open bottle weighs and adds its share of a bottle.

**Tonight's count** (kind `tonight`): up to twenty things in use, first those with less on the books than a usual day takes or below zero, then by what a day's use is worth. A count line can be said aloud where the browser can hear (`SpeechRecognition`, which sends the audio to the browser maker's service), typed, scanned to by barcode, or for an open bottle weighed.

**Cook this today** (`/stock/today`). Batches that expire within two days and the dishes that use them, with a special price: a fifth off, never under twice the cost, never above the usual price. "Offer it today" makes a price rule for this branch that ends tonight.

**Spot weighing** (`/portion-check`, `/stock/portions`). The kitchen weighs an ingredient on a plate and says who cooked; the recipe's figure is read on the server. The report is by cook and by dish over four weeks, and the cost is the average difference times every plate sold: an estimate from a sample, not a measurement. Nothing is weighed by itself, and shifts are not told apart.

**What else can I use** (E66, top of `/stock/substitutes`). Choose what cannot be had: the same thing from other suppliers (for whoever may see purchasing), then other things measured the same way and of the same category, or agreed as a swap, each with the allergens it would add to each dish, what is on the shelf, its price and each dish's cost with it (costs only for `stock.view_cost`). "Use this instead" saves a swap for every recipe if none is agreed (needs `stock.recipes`) and starts it; a cook can start only agreed swaps. A replacement with no allergens marked says so, and to check its label. Nothing is guessed from names.

## Recipe book

`/pos/recipes`, for the kitchen (`stock.recipe_book`): each dish with a recipe, its amounts for one portion as stock counts them, the method's lines as steps, and photos. No cost is sent. `stock.approve_recipes` approves a dish, which locks its item recipe and photos (`recipe_locked`) until unlocked. Photos are private files. Recipes of options and of prepared items are not covered.

## The right plate (E61)

The recipe card of the kitchen screen (a branch switches cards on under Order rules) starts with the recipe book's photos of the finished dish, and gives the steps in the language the cook's screen is set to where somebody wrote them on the book page (`stock.recipe_steps`, nine languages, `stock.recipes` to write). Steps remember the method they were written from: after the recipe changes they are not shown, the book says to write them again, and the card gives the new recipe's own steps. An approved recipe locks them with the rest.

Open: the steps are typed, there is no machine translation; set-menu dishes have their own card and steps; recipes of options and prepared items have neither.

## Yield test (E64)

A bought ingredient's panel has a "Yield test" tab: what was weighed before trimming and what was left (`stock.yield_test`, only added; `stock.waste` to weigh). The figure offered is all that came out of all that went in over the branch's last three weighings. "Use this in costs" (`stock.recipes`) writes it into the ingredient's usable share, which recipe costs and stock deduction already read; costs of past sales stay as frozen. The share belongs to the company, so the last one applied counts in every branch.

Open: trim that has its own use (bones for stock) is not valued; a prepared item has no test, its batch already records what came out.

