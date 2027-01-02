# Ordering

Orders, kitchen tickets, checks and split bills. Screens: tables and order taking (`/pos`), kitchen (`/pos/kitchen`), pickup (`/pickup`), order history, stations and order rules. Guests order from their own phones: the code on the table (`/t/:code`), the online shop (`/order/:branch`), a kiosk (`/kiosk`) and receipts by link (`/receipt/:token`). Staff set that up under Settings, Guest ordering.

## What it does

| Part | Rule |
| --- | --- |
| Order | One open order per table: opening it twice gives the same one. The number is short and starts again each business day. The fee profile is stored when it opens. |
| Lines | Changed freely until sent. After that only cancelled, with permission or a manager's PIN, a reason and "was it made". Seat can still change, and price with `ordering.change_price` and a reason. Nothing is deleted. |
| Sent twice | The till gives every tapped item a `key`. A basket sent again after a lost answer adds only what is new, and the till drops what the server already has. |
| Countdowns | `takePortions` when ordered, `returnPortions` when dropped before it was made. |
| Allergies | A line with an allergen of the guest stops until a person confirms. The confirmation is logged and printed on the ticket. A yes counts only for the allergens shown (`sawAllergens`). |
| Allergies that travel | Moving or merging carries allergies, notes and guest, and asks where food and allergy meet for the first time. A second phone or guest at the table adds theirs. Saving the form only adds (`allergies`) and removes by name (`removeAllergies`). |
| Kitchen acknowledges | A ticket with an allergy nobody in the kitchen has said they saw cannot move on, also when it is told late; ready food comes back until somebody looks. |
| ID | Alcohol and shisha need one answer per order before staff can send (`id_check`), logged in compliance. Alcohol is 21 everywhere until the RAK circular is seen. |
| Discounts | Limits per role, approval above them. |
| Checks | By seat, item, equal parts or amount. Every fils is accounted for. |
| Payment | `applyPayment` locks the check, refuses more than is open, and issues the invoice with the last payment. The same `paymentId` counts once; sent again it returns the invoice's id. |
| Guest orders | `placeGuestOrder` sends food to the kitchen at once. Only lines that need an ID check (alcohol, shisha) wait for staff, or everything when the branch asks for it. Notes are kept with their writer. |
| Alcohol and shisha | `application/serving.ts` asks compliance when a line is added and again when it is sent: licence, hours, dry days, never outside the premises. The error `serve_<reason>` names the items. Nobody can wave it through, so there is no approval for it. |
| Kitchen | Stations, tickets per station and course, bump, recall, expeditor view with what is ready to hand out, late marks. One station makes everything until more are set up. A ticket's age counts from when it was fired, so pre-orders are there on their day. |
| Floor | Served and to-clear table states, my tables (floor sections), calls on every till screen, rush and fire all, hold a counter sale, repeat a regular's last visit. |

## Help for the kitchen

Each is off until a branch switches it on under Settings, Order rules.

| Part | Rule |
| --- | --- |
| Recipe card | One tap beside a dish on a ticket. One portion (or the weight sold) as it was ordered: sizes, extras, swaps and things left out counted by stock's own rule (`recipeAsOrdered`), prepared items named as they are, packaging not listed, no cost. Steps are the lines of the recipe's method. The ticket's allergy warning stays on top. |
| Cooking together | Each dish of a ticket says when to start it: the longest first, the others by the difference in the items' preparation minutes, counted from when the ticket is started (`ticket.started_at`). Dishes without a time are left to the cook. Only within one ticket: two stations are not lined up. |
| Bag check | Takeaway, own delivery, delivery-app, phone and online orders with no table (not counter sales, which are often eaten in). Every sent line and each extra the branch lists is ticked, then the number of bags chosen. Until then no ticket of the order can be handed out (`pack_check`), by anybody, a delivery app included. Something sent later opens the bag again. `ordering.bag_packed` prints one label per bag (devices: label printer, else receipt printer); `/print/bag/:orderId` prints them from a browser. The cloud kitchen pack has its own packing screen (`segments.md`): a venue uses one of the two. |

## Next-order offers

Reports, Next-order offers; off until switched on, for each channel by itself. Orders that leave (no table) get one code when they are first sent (`ordering.offer_issued`, printed by devices on the receipt printer; `/print/offer/:orderId` from a browser). In the own online shop the code takes its share off each dish, not off delivery, as a discount with no staff limit. A code works once; a mobile number takes one offer once, and changing the share or the lines on the slip makes a new offer. A cancelled order gives the code back. Delivery apps are off by default because many forbid leading their customers elsewhere; it is one switch for all of them.

The number is not proven, so somebody could use a friend's. A code works at the branch that gave it.

## Iftar at Maghrib (E49)

Off until switched on (Settings, Order rules). A guest who orders ahead of a booking that spans Maghrib is offered "Maghrib (iftar)", chosen by default. The food is to be ready a set number of minutes earlier (5 unless changed), so that it is on the table as the fast is broken; its ticket goes to the kitchen the usual notice before that, or longer for a slow dish, and counts as late once it is not ready in time.

- Maghrib is the sunset of the branch's place, worked out without a connection (`core/sun.ts`): the place typed on the card, else the one told to the online shop, else the middle of the emirate's main town. **An official time typed in for a day wins**, and moves food not yet started.
- Offered in Ramadan by the astronomical estimate (two days' grace before), and on any day with an official time typed in.
- The kitchen and table screens show a countdown from three hours before; `/pos/iftar` lists the tables, what is ready first, with "On the table". `ordering.guest_order.at_maghrib` marks the order; a guest who chooses another time takes the mark off.
- The online shop's limit of orders a quarter of an hour does not hold for Maghrib: everybody wants the same minute.
- For the Ramadan switch (E34): `saveIftar`, `readIftar` and `iftarAt` are exported from the module.
- Open: only orders paid ahead with a booking. Walk-ins and the online shop's pick-up are not offered it. Calculated times were checked against published tables for Dubai only, to two minutes.

## Children first (E46)

A dish marked "A children's dish" on the menu (`catalog.item.for_children`) goes to the kitchen on a ticket of its own, marked "Children first" and ahead of the queue. At a table, the other food sent with it is held for 5 minutes (Settings, Order rules: 0 to 20) and then fires by itself; drinks never wait, a takeaway is not split in time, and "Fire" releases it sooner. On the guest's phone a button shows only those dishes, as large pictures (`children-menu.tsx`, loaded when opened). On by default: it does nothing until a dish is marked.

Open: food sent to the kitchen in a later round is not held back for the children; the waiter's order screen has no picture view of its own.

## Guests' phones

| Part | Rule |
| --- | --- |
| Visit | Scanning starts a session in its own cookie: 4 hours at a table, 3 in the shop, 15 minutes at a kiosk. At a table it ends when the bill is paid. |
| Sending | Straight to the kitchen and onto the table's one bill. Staff accept only lines that need an ID, or everything if the branch or shop asks for it. |
| What a guest sees | The table's lines with the names guests gave, the totals, their own notes. No staff names, costs, stock counts, phone numbers or other tables. |
| Per area | Look only, order, order and pay, or pay only: the guest sees and pays the bill by code and orders with the waiter. |
| Calls | Call a waiter, bill in cash or by card. One open call of each kind per table, shown on the tables screen. |
| Paying | All, my dishes, a share or an amount, with a tip, through `payments.startOnlinePayment`. |
| Known guest | A code sent to a mobile brings allergies and wishes, the usual order and other favourites, to repeat with one tap. A dish counts as theirs when their own phone sent it or nobody else was eating. |
| Code limits | 3 codes per page and per number and 100 per branch in an hour; the manager is told when the 100th goes. |
| Shop | Pick-up or delivery, now or later, areas with fee and smallest order, opening hours, pause. No alcohol or shisha. |
| Busy kitchen | One tap on the tables screen: longer times and fewer orders per quarter of an hour. A full time is answered with the next free one. |
| Pay first | Pick-up, delivery and kiosk, each on its own switch. The order has `pay_by`: it is on the bill, and `sendLines` refuses it. After 20 minutes the payment pages are closed, money already taken releases it, otherwise it is cancelled and its portions returned. While it waits it cannot be split, merged or have lines moved, and once the time is up no new payment page opens. Money that arrives later is a payment in doubt for a person. Dishes that need an ID check are ordered with staff. |
| Receipt | A link, which the guest can send to their mobile through the inbox, or have emailed from the company's email account (3 sendings per receipt, both ways together). An email waits sealed until the server that holds the account sends it, within a minute or, from a venue, once it has reached the cloud; the address is cleared once tried. |
| Rating | Stars and a word once the bill is paid and the food was had (online and kiosk orders: handed out, or an hour in the kitchen), once for each visit: a phone and the receipt of what it paid are one. It goes to the guests' feedback; 2 stars or less tell the manager. |
| Look | The logo and colour of the brand whose menu is on sale (on a receipt, of what was bought), on every guest page and on table cards; `brandColours` in core darkens a colour until text reads (4.5 to 1). The shop has a picture across the top. |
| Made-up online orders | Only orders from numbers nobody vouches for are counted (no code, never served, not paid, not accepted). Past the shop's number an hour (20) new ones wait for staff, who are told once; with 60 waiting unanswered, nobody unproven can order. Table orders are not part of this, and neither are orders that are paid first. |
| Venue server | The cloud passes a guest's requests to the venue. While the venue is away the page shows the menu and asks to order with staff. On the venue's Wi-Fi it answers by itself. |

### Small things on the guest's phone (`docs/EXTRAS.md`)

- **Build it as you like (E41).** Leaving out and swapping are the dish's "remove" and "choice" groups. Price, allergens, the allergy warning and calories follow each tap (`dishAllergens`, `dishCalories` in core, the same sum the server makes). An option's calories are what it adds; a minus figure takes away. A dish without its own figure shows none. An extra's recipe allergens count like ticked ones.
- **My spice level (E44).** The owner marks a choice group "asks how spicy" (mildest first). The phone keeps the place of what was taken and picks it on the next dish that asks; nothing is kept on the server. The kitchen reads it as any other choice.
- **Portion truth (E42).** An item may say its weight, number of pieces and for how many, and carry the venue's own photo with a hand or a fork for size (`catalog.item`, typed under Food information). The dish sheet shows them. Left empty, nothing is said.
- **Large letters and read aloud (E47).** "Larger letters" grows the whole page by 30% and stays on the phone; a kiosk returns to ordinary letters for the next person. The menu (as filtered) and a dish can be read by the phone's own voice; how good it sounds, and whether Arabic is there, depends on the phone. Not heard on a real phone.
- **Guide price in a tourist's currency (E52).** Off until switched on (Guest ordering). US dollars at the official peg (`USD_PEG`, `packages/uae-rules`, from a secondary source); other rates are typed with their source and date and hidden after 31 days. Shown beside the menu price and under a dish; the bill, the buttons and every payment stay in dirhams. No rate service is connected. The till's rates for foreign notes are a different figure (what the venue pays for them) and are not used.
- **Not happy (E50).** At a table, a quiet button under the bill sends a call of kind `manager`. Only those with `ordering.answer_unhappy` (managers and the owner) are told, see it on Calls and can close it; it also goes to their phone where notices are connected. Off per branch under Settings, Guest ordering. A table code or "staff open first" applies to it as to the bill.

### Lost and found (E54)

`/lost` (Sell group). What was found, a photo, the table or place; the time and the person are noted. For a table, "Who sat there?" lists that business day's orders on it, with name and number from the order, the guest's profile or the booking (needs `guests.find`). "Ask on WhatsApp" opens the staff member's own WhatsApp with the words written and records who asked: the system sends nothing. Closed as given back or got rid of, once. The photo is private (`ordering.take_orders`). A table that was moved or joined is looked up by the tables its order has now. No reminder or disposal deadline.

### Orders taken on the phone

The incoming-call window and the inbox open an order in the caller's name. Beside the menu, staff set pick-up or delivery, the area (its fee becomes a line), the address (past ones offered) and the time, see the promised time and add the usual with one tap. "Send a pay link" texts a link to `/bill/<token>`; with "cook only once paid" it is a pay-first order. Opening the link starts a short guest session, so that the cloud passes the payment to a venue's own server.

### Ordering by WhatsApp

Switched on under Settings, Calls and messages. "Order" gets the shop's link; it carries a pass, good for two hours, with which the shop knows the guest's allergies and usual. "The same again" is placed as a preview and undone, so that every rule of the shop answers before anything is offered, then read back with the total; only "yes" places it, and only at that total. Anything naming an allergy, and any dish that meets an allergy on the profile, goes to staff. A branch with its own server gets the link only: the order is then placed in the shop, which the cloud passes on.

### Delivery areas

An area is a name, a circle around the branch, or an outline the owner draws on a square with the branch in the middle (`core/geo.ts`, `covers`). For a circle or an outline the guest's phone gives its position; it is checked and not kept, and the first area that holds it is chosen. Staff taking a phone order pick the area themselves. There is no map: no account with a map company exists. To add one, implement `MapService.locate(address, near)` (`setMapService`) so that a typed address works without the phone's position, and put map tiles under the drawing. That needs an account with geocoding for UAE addresses, a server key, a browser key for tiles, and the company's terms on storing positions.

### A restaurant's own web address

Settings, Guest ordering, in the cloud. The owner enters a name, adds a CNAME to our host and a TXT record that shows the name is theirs, and presses "Check now". It works while both are true: `/` and `/menu` open the shop, `/book` the booking page. **Certificate:** with `install.sh --domain`, the bundled Caddy (`deploy/Caddyfile`) fetches one on the first visit, only for names `/api/guest/domain-allowed` says yes to. Behind any other web server a certificate for the name has to be installed there. Links the system sends (receipts, bills) still use the system's own address. Not tried with a real domain.

### Smaller things

- The floor can pause orders from table codes and the kiosk (`ordering.guest_pause`); paying and calling for the bill go on. The switch shows where a phone ordered in the last 30 days.
- A delivery area can add minutes to the usual time. Links to guests use the restaurant's own web address once it is proved.
- A kiosk has a button that brings the screen within reach. A proven guest sees their points and stamps.
- A phone agent sees which other branch delivers to an area; the order is taken there by switching branch.
- Menus never offer what is sold only another way: open-price charges, and items another module plugs into `leaveOffGuestMenus` (sunbeds and day passes).
- The bill's rows come from `billRows` in core and always add to the total.

### The venue's own app

A guest can install the online shop from the browser (`/order/<branch>`): "Add to your home screen" on Android, Share then "Add to Home Screen" on an iPhone.

- Name, colour and icons come from the brand on sale online: `/api/guest/app/<branch>/manifest.webmanifest` and `icon-180|192|512.png`, made from the logo (a plain plate where there is none). It opens on the shop; the booking page and the loyalty sign-up open inside it.
- `public/guest-sw.js` keeps pages, code and public pictures, never an answer of the system. Without a connection the page shows the menu that phone saw last, with its date, and offers nothing that orders or sends. The kiosk and the staff app are not part of this.
- Offers as notifications: only where the company confirmed its telemarketing approval, only to a guest who proved their number, after reading the marketing consent and then allowing the browser. It is the marketing channel `app`: a campaign sent that way follows the same consent, sending hours, weekly most and alcohol check as the others. A phone can stop from the same button; a removed app is forgotten. The phone's push address is sealed (`guests.app_subscription`) and the cloud sends, also for a guest who signed up through a venue server.
- **Not tried on a real phone or a real push service.** Points and stamps show on the shop page once the number is proven; the "loyalty card" link is the sign-up page.

**Being in the app stores** is a different product step and none of it is built. It needs: a developer account for each venue, or one for MubinFlow publishing under the venues' names if the stores accept that (Apple is strict about many near-identical apps from one publisher); a wrapper (a Trusted Web Activity for Google Play, which also needs `/.well-known/assetlinks.json` on the address; a native shell for Apple, which usually refuses a bare website); push through Apple's and Google's services for the wrapper; store listings, screenshots, a privacy policy and data declarations; and a release for every store review.

### A photographed table code

Sending never waits for a waiter, so by default nothing stops a photo of a code except: the session is short and ends with the bill, each phone and table has limits, the card's code can be replaced, and staff are told when a phone orders at a table nobody had opened. The owner can add one of two checks: staff open the table first, or a four-digit code of the day on the table (5 wrong tries per page, 40 per table per day). Location checks were left out: indoors they fail and guests refuse them.

### Decisions

- A first-time guest can state allergies on their phone, with their consent. They count like a waiter's entry. Unless the venue remembers the guest, they are taken off the order a day after it closes (`stated_allergies`), not at payment: a table that pays first is closed while its food is made.
- A screen that staff share signs out when left, never the kitchen screen. A table's own leave-by time (from its booking or from staff) counts before the venue's long-stay minutes.
- A full kitchen (a set number of tickets) slows online and pick-up promises like the "busy" tap, without changing that tap.
- A deposit for an order is a payments deposit whose reference is the order, so the pay screen offers it first. Cancelling the order does not give it back: a person does, on `/pos/deposits`, as a venue may keep it.
- Curbside and drive-thru are not channels: they are a takeaway or phone order with `handover` and `car`, so packing, fees and what may leave the premises need no new case.
- An option may ask one more question (`catalog.option.follow_group_id`), one level deep. `packages/core/src/options.ts` says which questions are asked, for the server, the till and the phone. Migration 1205 adds the column to the catalog table.
- "On the side" is a flag on a chosen option. The allergens still count, as the thing is still brought to the table.
- The guests' pages are their own small app (`apps/web/guest.html`, `pages/guest/order`): types only from the contracts, no router or query library, system fonts. About 90 kB gzipped, most of it React.
- A guest's order on a table a waiter opened but took nothing for gets channel `table_qr`. Every guest's line is marked `from_guest`.
- The delivery fee is a bill line that is never sent to the kitchen and carries no service charge or municipality fee.
- The page asks every 6 seconds for what changed: guests have no live socket.

## Decisions

- A booked or walk-in party that sits down gets an order. If the host marks them gone (`reservations.left`) and nothing was ordered, it is cancelled; otherwise it stays until paid.
- Every table is `'up'` and has a `branch_id`. Only the server in charge of a branch changes its orders (`branch_elsewhere` otherwise), so a venue works the whole evening without internet.
- The order number is not unique in the database. A replaced venue server can hand in late orders with numbers already given out.
- A guest who asks to be forgotten is taken off their orders. While an order is open the allergens stay, as nobody's. Closed orders lose them.
- The log does not name guests, because it cannot be erased.

## For other modules

- `setGuestCodeSender(services, sender)` is where the inbox plugs in real messages. Without one, a production server offers no codes.
- `setGuestReceiptSender(services, sender)` is the same for receipt links.
- `applyPayment(ctx, checkId, payment, { roundingFils?, buyer? })` and `placeGuestOrder(ctx, input)`, both from `index.ts`. Both must run on the server in charge of the branch.
- A table QR code is turned into `tableId` with floor's `tableByQrToken`.
- Printer routing is on the station as data.

## Testing

`ordering.test.ts`, `allergies.test.ts`, `preorders.test.ts`, `id-check.test.ts`, `floor-service.test.ts`, `two-servers.test.ts` (an evening offline), `domain/*.test.ts`, `e2e/ordering.spec.ts`. Guests: `guest.test.ts`, `test/scan-to-books.test.ts`, `e2e/guest-ordering.spec.ts`.

- An answer to "send" can be lost. Every basket line has its own key, so a basket that comes again, also from a
  page loaded anew, is never made twice: all of it there gets the first answer, part of it is refused for the guest
  to look at (`already_sent`). The phone drops from its basket what `state.taken` says has arrived.

- The guest's menu can be filtered by allergen and by diet. A dish is called free of an allergen only where the
  dish and every question that adds food to it are marked as checked (`catalog.option_group.allergens_checked`);
  otherwise it says "ask us". Diets, halal among them, are only what the venue states.

- Suggestions: the owner's own rules first, then what this branch's orders of the last 90 days show is bought
  together (`domain/together.ts`), worked out each night. The same checks apply to both: sold out, already ordered,
  allergies. The guest's phone shows no suggestions yet.

## Open

- Messages (codes, receipts) leave only where the branch has WhatsApp or text messages connected; on a server that does not run for real a test sender logs them.
- Weighed and open-priced dishes are ordered with staff.
- A kiosk order waiting to be paid at the counter expires after 20 minutes like an online one.
- After ordering, the kiosk shows the code of the bill (pay on your phone) and, where a card machine is assigned to that tablet (Settings, Printers and hardware), "Pay by card here". A kiosk never uses any other machine. A lost answer sends the guest to the staff.
- No courses, seats or split by guest on the phone.

- No printing: tickets and bills are data and a browser print page.
- No training mode, upsell prompts or voice.
- Taking payment for alcohol that was never sent does not ask for an ID again: the till asks when it is tapped.
- A basket not yet sent is shown to others as whose it is and how many items. Its contents are kept on the server that takes the orders too (`ordering.unsent_basket`, never synced), so that a spare till or tablet can carry it on: Take over a broken till, on the order screens. The taps keep their ids, so a device that comes back cannot add them twice. The guest attached at the counter is not carried, and a tap made in the instant the device dies is lost.
- A paid bill is opened again from payments (`docs/modules/payments.md`). The order's tables are not taken again.
- A guest is attached under "More" (needs `guests.find`), by a reservation or by a guest order. Loyalty redemption at the bill belongs to payments.

## Live topics and speed

- `ordering` is announced for every change to an order or ticket. The waiters' box of guests' calls listens to
  `ordering.calls` only, announced with a call, an answer to it, the guest settings and the shop: announce both when
  you add something the box shows.
- The kitchen screen reads the 20 tickets finished last, not everything finished lately.

**A price that changes during a sale.** A basket line remembers the price it was added at (`told`, on the device
only) and keeps showing it. When the menu says another, the till names the item with what it was and is, and takes
no money and sends nothing until the cashier accepts. The menu is live; before paying, holding or sending the till
also reads it again, for a till that missed the news. Offers and discounts are worked out by the server and are not
part of this.

## Speed for a cashier

- **This hour first.** With "Offer first what sells most at this hour" on (Ordering rules), the first tab holds the
  twenty dishes most sent within an hour either side of now over 28 days, filled up from the fortnight's best.
- **Search** takes the first letters of words ("fl wh"), initials ("fw"), any part of a name, in English or Arabic,
  or the number in the dish's barcode field (a short number of the venue's own, or what a scanner reads).
- **Keyboard and scanner.** Whatever is typed on the counter goes to the search. Enter adds the first dish found;
  Enter with nothing typed takes payment; on the pay screen Enter takes the exact cash; Enter again starts the next
  sale.
- **Repeat the last round** is one tap on a table's screen while nothing else is being put together.

Measured by `e2e/till-speed.spec.ts` on the production build. The seconds are the browser's own, with no time to
think or move a hand: they show what the system costs, not how fast a person is.

| Sale | Taps | Seconds |
| --- | --- | --- |
| One coffee, paid in cash (counter) | 3 | 0.6 |
| The same by keyboard | 3 letters and 4 Enter | not timed |
| Four people split a table by what each had, each pays cash (seats were taken with the order) | 11 | 2.9 |
| Bar tab of twelve drinks (one round of four, repeated twice), paid in cash | 16 | 11.9 |

Without seats, splitting by dish is done with "By item": one tap a dish and one "Another bill" a person.

## The waiter's menu

With more than 12 pages the side menu folds into groups. A route marked `nav.pinned` stays at the top, outside its group: Tables, Calls and Till (where the bills wait for money). Calls (`pos/calls`) lists the tables that called and the orders sent from guests' phones, with their number beside the menu entry; `useWaiting` counts for both that number and the till screens' bell.

The dish search takes whatever is typed on the screen, so it is marked `data-scans`: a scale label or a guest's card scanned on the order screen still reaches the scanner's handler, which clears what it typed there.

## Leftovers near closing

Off until switched on (`/leftovers`, menu). A manager offers a dish: a lower price, a number of portions, a collect-by time and the use-by time read off the food safety label; collecting can never be after use-by, and nothing is listed after it. Guests open `/leftovers/<branch>` (the venue shares the address), pick, give name and mobile and pay at once; it becomes an ordinary web pick-up order at the offer's price, so the kitchen, the stock (recipe use) and the tax invoice work as for any order. Unpaid orders free their portions after 10 minutes. A dish whose choices have a usual answer is sold with it. Never alcohol, shisha, anything with an age to it, set menus or food by weight.

The portions are the number the manager counts: stock is consumed when sold, but the system does not know how many cooked portions are left, and it has no record of use-by times for cooked food, so that time is typed in. No refund rule beyond the ordinary ones; the page says none is given unless the venue cannot hand it over.


## Office round (E53)

- Switched on in the online shop's settings; the page is `/round/<branch>`. Whoever starts it says the pick-up time, when choosing closes (the kitchen keeps its lead time after that) and who pays.
- Each pays their own: every choice is an ordinary paid-first pick-up order, named "Sara · Ali" for the bag; unpaid ones lapse when the round closes.
- The host pays: choices wait and become one order with the person's name as a note on every line.
- Two links: the host's shows everything, the colleagues' only their own choice. Only the menu of the online shop (no alcohol or shisha); set meals and weighed dishes are left out. Allergies are not asked on this page: people with one order from the full shop.

## Mistakes and returns book (E60)

"This came back" on a sent dish: the order screen (till and waiter phone), and the kitchen's "Done" list.

- One endpoint records it and does what was chosen through the ordinary ways: **made again** is a new kitchen ticket
  marked again and first in line, with no charge; **swapped** and **taken off** are the ordinary cancellation with its
  approval; **nothing** only writes it down.
- Stock: the first use of the ingredients is the sale. A dish made again books one waste entry (`returned_by_guest`).
  A dish taken off is not booked again.
- Foreign object and allergy open one incident in compliance, which tells the manager.
- The note is sealed. Cook and waiter are named only on pages for `ordering.view_history`; the person concerned sees
  their own at `/came-back` and adds their side.
- The book is `/returns`: one month against the month before. "Shift" is the part of the day (morning, afternoon,
  evening, night), not a rota shift. A dish without a recipe has no food cost and the page says so.
- Open: a dish on a bill already paid can be made again or noted, not taken off (that is a refund, done at the till).

## Fire drill (E98)

A practice shift can be started as a ten-minute drill: no card machine, or no internet. It is practice mode, so no
figure is touched. In the card drill the till refuses a card for a practice bill. The practice page ticks off an order
sent and money taken, says what to do on the real day, and what was done goes into the activity log with the end of the
shift. The drill does not cut the network: a venue without its own server really does stop when the internet does.

