# Extras: what should put us above every other system

Decided on 2 January 2027 with the owner: first every feature any competitor has that makes sense in the UAE, then 30 to 40 more on top.

- **Part 1, competitors:** the 298-item checklist (`docs/CHECKLIST.md`) came from the first study. The second sweep of about 60 products found 41 more (`docs/research/06-second-sweep.md`, from search extracts, some from memory). They go before part 2.
- **Part 2 and 3, our own:** the 100 ideas below. They are ideas, not promises. "New" means that our first study did not find it in the products it read; each is checked once more before anybody says "nobody else has this" to a customer.

State: `idea`, `building`, `done` (by the rule in `CLAUDE.md`).

## The guest

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E1 | See your table before you book: photo of the view, sun or shade at that hour, noise, distance to the stage | Fewer calls, better tables sold | building (venue-booking): photos, sun or shade, noise and distance to the stage built, not yet on main |
| E2 | Table worth more: a better table offered for a higher minimum spend while booking | More income from the same room | building (venue-booking): built, not yet on main |
| E3 | One allergy card for life: told once, warned at every table, shop and booking of the company, checked against each recipe as it is today | Trust, safety | partly there: first part built (docs/modules/publicpage.md) |
| E4 | Group order from many phones: everyone sees the shared basket, who ordered what, pays their own or a share | Big tables without a waiter | idea |
| E5 | Order before arriving: book, choose the food, it is fired when the party sits down | Faster lunch turns | building (built, not on main) |
| E6 | "When will my food come": an honest time worked out from the kitchen's load now | Fewer complaints | idea |
| E7 | Ask the menu: "something light without nuts under 60 dirhams", in any of the offered languages, answers only from real recipes | Sells more, helps tourists | idea |
| E8 | Occasion helper: birthday or proposal booked with cake, flowers, music, paid in advance, with a task list for staff | New income | building (venue-booking): built, not yet on main |
| E9 | Waiting list that fills gaps: a cancelled table is offered by WhatsApp to those waiting, first to answer and pay has it | No empty tables | building (venue-booking): built, not yet on main; WhatsApp never tried with Meta |
| E10 | Parking and valet on the same link: ticket by QR, "bring my car" from the bill page | Belongs to the evening here | partly there |

## Regulars

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E11 | Who is coming tonight, in 30 seconds: a briefing for the team before service with regulars, allergies, occasions, last complaint | Guests feel known | building (people-rest) |
| E12 | Win-back by itself: a slipping regular gets the offer that worked for similar guests, with consent and a limit, and the owner sees what came back in dirhams | Measured return | idea |
| E13 | What a regular is worth in a year, and what losing them costs | Right decisions on comps | idea |
| E14 | Company guests: monthly invoice, allowed people, limits and a report for the company | Business lunches | done: `/money/customer-accounts` (people and limits, "Month report"), chosen at the till |

## Kitchen and stock

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E15 | Cook this, not that: what should be used today before it spoils, as a special with price and margin ready to publish | Less waste | building (supply-rest): built, not yet on main |
| E16 | Weight against recipe: which cook, shift or dish uses more meat than the recipe says | The biggest hidden loss | building (supply-rest): by cook and dish from spot weighing; not by shift |
| E17 | Count by walking: shelf order, voice or scale, only the twenty items that matter tonight | A count in ten minutes | building (supply-rest): built, not yet on main; a real scale and real speech never tried |
| E18 | Supplier watch: short deliveries, late vans, prices creeping up, a score for each, with a ready message to the supplier | Stronger buying | building (supply-rest): built, not yet on main |
| E19 | Order proposal that knows weather, Ramadan, holidays, bookings and events | Neither too much nor too little | building (supply-rest): bookings, events, holidays and Ramadan; no weather |
| E20 | Fridge alarm with money: what is inside, what it is worth, how long it holds, what to move first | Saves stock, proof for the inspector | building (installer): from typed readings, no sensors |
| E21 | Kitchen load balance: when grill is full, the guest's menu shows other dishes first and waits are longer there only | Calm service | idea |

## The owner's money

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E22 | Profit live: what was earned tonight after food, wages and rent, while it is still tonight | Act before closing | done: the owner’s home (`/`), "Net profit today" and what it is made of |
| E23 | Will I have enough money: cash for the next 8 weeks with wages, rent cheques, VAT and suppliers, with a warning early | Cheques bounce otherwise | done: `/money/cash-flow` (13 weeks; warns of a cheque the money will not cover) |
| E24 | Every dirham from the payment company and the delivery apps checked against our own sales, and the claim letter written | Money found | building (built, not on main): `/money/fee-check` (claim letters for payment companies and delivery apps; never tried on a real statement) |
| E25 | Lost-sales meter: what was not sold because a dish was out, the kitchen too slow or no table was free | Shows what to fix | building (insights): built, waits for merge |
| E26 | What if I open at 7, add a branch, raise wages: answered from the venue's own numbers | Plans, not guesses | building (insights): built, waits for merge |
| E27 | Bank file: a loan-ready report with sales, profit and cash, signed by the venue, for a bank or investor | Growth | building (built, not on main): `/money/month-end`, "Report for a bank" (`/print/bank-report`) |

## Staff

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E28 | Training that follows mistakes: a wrong void or missed upsell brings a one-minute lesson in the person's language | Staff change often here | building (people-rest) |
| E29 | Fair tips seen by everyone: how the pool is shared, each person's part at once | Fewer fights, people stay | building (people-rest) |
| E30 | Shift swap with law check: rest hours, midday break, overtime, cost | No fines | building (people-rest) |
| E31 | Translate between staff: kitchen notes and messages in each person's language | Mixed teams | building (people-rest) |

## The law of the UAE

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E32 | Inspector mode: one code opens exactly the papers this authority asks for, nothing else | Inspection in minutes | partly there (7.20.7) |
| E33 | Self-inspection score: the municipality's own points answered from real data each week, with what to correct | Better grade on the door | idea |
| E34 | Ramadan, Eid and National Day at one press: hours, menus, rota, shorter staff hours, iftar sittings, prices, and back again | Takes days elsewhere | partly there |
| E35 | VAT health check each week: what would be asked in an audit, corrected before the return | No penalties | building (built, not on main): `/money/vat` (weekly health check) |

## Nights, beach and events

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E36 | Promoter truth: who really brought guests and what those spent, commission worked out | No arguments | done |
| E37 | Bottle on the way: from the bar to the table, each hand-over scanned, measured against the stock | Stops theft | partly there |
| E38 | Crowd and licence count: people inside against the allowed number, from door and bills | Safety and licence | done |

## Running it

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E39 | Owner's assistant on WhatsApp: "how was last night?", "raise the latte by 1 dirham", answered from real data, changes only after a yes and with the person's rights | The owner never opens a laptop | building (built, not on main), never tried with a real WhatsApp account |
| E40 | Move in over one night: read the old system's files, run beside the old till for a day, show every difference, then switch | Takes away the fear of changing | building (built, not on main) (setup); no real till’s file tried |

## Not without a clear yes

- Recognising faces of guests: personal data of a special kind, high risk.
- Collecting donations on the bill: in the UAE only licensed bodies may collect; possible only together with one.
- Prices that rise with demand: possible as happy hours and time prices; secret rises harm trust and may break consumer rules.

# Part 3: sixty more, so that our own list is one hundred

The product owner asked on 2 January 2027 for "maybe additional 100 features" on top of what everybody has. E1 to E40 are above. Before one is built, its builder checks what is already there: a few are half built under another name. Order of building: first what saves or earns a venue money every week, then what is pleasant.

## The guest

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E41 | Build it as you like: take an ingredient off or swap it with one tap, and price, calories and allergens change at once | Fewer wrong dishes | building (built, not on main) (claude/x-guest): on the guest’s phone; option calories typed under Menu, Options |
| E42 | Portion truth: weight, number of pieces and "for how many" beside a photo with a hand for size | Fewer returns | building (built, not on main) (claude/x-guest): the venue types the figures and takes the photo |
| E43 | A few seconds of film for a dish, the venue's own | Sells the special dishes | idea |
| E44 | My spice level, remembered and told to the kitchen | Fewer returns | building (built, not on main) (claude/x-guest): on the guest’s phone, for choice groups marked “asks how spicy” |
| E45 | Fair split: drinkers pay the drinks, shared dishes go over those who shared, children pay nothing | No arguments at the table | building (built, not on main) |
| E46 | Children first: their food is fired before the others', with a menu of pictures they can choose from | Families come back | building (built, not on main) (claude/x-kitchen): children's dishes fired first, picture menu on the guest's phone; not yet on main |
| E47 | Large letters and a menu read aloud, for older guests and people of determination | Everyone can order | building (built, not on main) (claude/x-guest): on the guest’s phone, with the phone’s own voice |
| E48 | Needs told once: ramp, high chair, quiet corner, prayer room, and the right table kept | Guests feel known | building (built, not on main) (claude/x-guest): on the booking page and in the host’s dialogs |
| E49 | Maghrib to the minute: iftar orders paid ahead land on the table as the fast is broken, kitchen and runners counted down | The hardest half hour of the year | building (built, not on main) (claude/x-kitchen): orders paid ahead with a booking; not yet on main |
| E50 | Not happy? One quiet tap calls the manager while the guest is still there | Solved before it is a bad review | building (built, not on main) (claude/x-guest): from the table, seen only by managers |
| E51 | Treat a friend: pay for a coffee or a dish and send it as a link | New guests, paid in advance | building (built, not on main) |
| E52 | Price shown beside it in the tourist's own currency, as a guide only | Tourists order without fear | building (built, not on main) (claude/x-guest): dollars at the peg, other rates typed with source and date |
| E53 | Office round: one link collects what ten colleagues want, each pays their own, one pick-up | Big morning orders | building (built, not on main) |
| E54 | Lost and found: photo, place and date, and the guest who sat there is asked | Small thing, long remembered | building (built, not on main) (claude/x-guest): `/lost`; staff ask from their own WhatsApp or phone |

## Regulars

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E55 | Family card: children with age, allergies and birthday, with the parent's yes | Whole families stay | building (built, not on main) (x-regulars): on the guest profile; shown on guest search, the order and today's regulars |
| E56 | Promise book: what a manager promised ("the next dessert is on us") is there at the next visit, in every branch | Promises kept | building (built, not on main) (x-regulars): `/guests/promises`; shown on the order, guest search and today's regulars |
| E57 | Complaint to the end: one person in charge, a deadline, what it cost, and a question to the guest afterwards | Complaints turn into regulars | building (built, not on main) (x-regulars): on `/guests/feedback`; the question goes by WhatsApp or text message, never tried with a real account |
| E58 | Why they left: one question to a regular who stopped coming, the answers counted | Shows what to repair first | building (built, not on main) (x-regulars): on `/guests/slipping`; never sent through a real account |
| E59 | First visit to third visit: the three weeks that decide whether someone becomes a regular, followed by themselves | The cheapest growth there is | building (built, not on main) (x-regulars): `/guests/first-visits`; messages off until switched on, never sent through a real account |

## Kitchen and stock

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E60 | Mistakes and returns book: each dish that came back, why, whose mistake, what it cost, made again or taken off, and what to teach | The owner's own wish; the loss nobody writes down | building (built, not on main): building (ordering-faults) |
| E61 | The right plate: photo and steps on the kitchen screen, in the cook's language | The same dish on every shift | building (built, not on main) (claude/x-kitchen): plate photos and steps in nine languages on the recipe card; the steps are typed, not machine-translated; not yet on main |
| E62 | Frying oil by use: counted from the baskets sold, with the change due and the check written down | Saves oil, passes inspection | building (built, not on main) (claude/x-kitchen): baskets from the fried dishes sold, change due, change and check written down; not yet on main |
| E63 | Thaw and prepare plan for tomorrow from bookings, weather and last weeks | Nothing frozen at noon, nothing thrown away at night | building (built, not on main) (claude/x-kitchen): from the same weekdays, bookings, events, holidays and Ramadan; no weather; not yet on main |
| E64 | Yield test: what really comes out of a whole fish or a box of tomatoes, straight into the cost | True cost of a dish | building (built, not on main) (claude/x-kitchen): weighings per ingredient, the share put into costs by one press; not yet on main |
| E65 | Price shock: chicken went up 8%, these five dishes lose money, this price would repair it | Margin repaired the same day | building (built, not on main) (claude/x-stock): `/stock/price-shock` |
| E66 | What else can I use: a replacement when a supplier fails, with its allergens and its cost | Dish stays on, guest stays safe | building (built, not on main) (claude/x-stock): top of `/stock/substitutes` |
| E67 | Energy by hour: electricity, water and gas bills against sales, and what runs while nobody eats | A cost nobody watches | building (built, not on main) (claude/x-stock): `/energy`; hours while shut need the meter read at lock-up and opening |
| E68 | Repair or replace: each machine's repairs, days out of use and age, with advice | No money into old machines | building (built, not on main) (claude/x-stock): Safety records, Equipment |
| E69 | Trays and pots that must come home: who has the harees pot, since when, deposit held | Catering stops losing them | building (built, not on main) (claude/x-stock): `/containers` |

## The team

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E70 | Ready in one day: a new person's first shift with short tasks on the practice till, signed off | Staff change often here | building (built, not on main) (claude/x-team): `/my` and `/team/first-day` |
| E71 | Too much: who had too many late nights, short rests or hours, told before they leave | Keeps good people | building (built, not on main) (claude/x-team): on `/team/attendance` |
| E72 | What each person will cost next year: visa, health card, ticket, end of service, month by month | No surprise bills | building (built, not on main) (claude/x-team): `/team/costs` |
| E73 | Shift handover that is read: what broke, what ran out, who is unhappy, signed by the next shift | Nothing falls between two shifts | building (built, not on main) (claude/x-team): `/my` and `/team/handover` |
| E74 | Something is wrong: voids after the bill, drawer opened without a sale, discounts for the same friend, shown with the facts and never as an accusation | Stops theft fairly | building (built, not on main) |
| E75 | How was your shift: one tap without a name, seen only from five people up | Trouble seen early | building (built, not on main) (claude/x-team): on `/my` and `/team/attendance` |
| E76 | Camera moment: from a void or a drawer count to that minute in the venue's own recording | Minutes instead of hours | building (built, not on main): building (operator) |

## Money and decisions

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E77 | Three things today: only the three actions worth most dirhams this morning, each with its button | An owner has five minutes | building (built, not on main) (claude/x-decisions) |
| E78 | Break-even clock: at what time today the day has paid for itself | Everyone understands it | building (built, not on main) (claude/x-decisions) |
| E79 | Try a price: one dish, one branch, two weeks, then a clear answer with the guests counted | Raising prices without guessing | building (built, not on main) (claude/x-decisions) |
| E80 | Before and after: every change of menu, hours or staff is remembered and judged after 30 days | Learning instead of opinions | building (built, not on main) (claude/x-decisions) |
| E81 | What a seat earns: by table, hour and day, and which tables stand in the wrong place | More from the same rent | building (built, not on main) (claude/x-decisions) |
| E82 | The true profit of an app order, after commission, packing, offers and refunds, for each dish | Which dishes to take off the apps | building (built, not on main) |
| E83 | Neighbours' prices: noted by hand, compared with ours | Prices set with open eyes | building (built, not on main) (claude/x-decisions) |
| E84 | What is on in town: matches, concerts, school holidays and long weekends in the forecast, and what they did last time | Right staff, right stock | building (built, not on main) (claude/x-decisions) |
| E85 | How we compare: against similar venues, only from ten venues up, nobody named | Every owner asks this | building (built, not on main) (claude/x-business): `/reports/compare`, not yet on main; shows numbers only once ten companies have joined |
| E86 | Partner's page: each partner's share, what was paid out, one statement a month | Peace among partners | building (built, not on main) (claude/x-business): `/money/partners`, `/money/my-share`, not yet on main |
| E87 | Ready to sell or franchise: three years of clean figures, contracts and licences in one sealed folder | A better price for the business | building (built, not on main) (claude/x-business): `/money/sale-folder`, reader at `/sale-folder/:token`, not yet on main |
| E88 | Ask any number "why": from a total down to the bills behind it, everywhere | Trust in the figures | building (built, not on main) (claude/x-decisions) |

## The authorities

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E89 | Inspection report read in: the paper or PDF is kept, readable and searchable, each remark becomes a task with a person, a deadline and a photo of the repair | The owner's own wish | building (built, not on main) (claude/segments): `/compliance/inspection` |
| E90 | Fines book: what, where, how much, until when to pay or object, and what stops the next one | Fines are not paid twice | building (built, not on main) (claude/x-business): `/compliance/fines`, not yet on main |
| E91 | Report shelf: every ready-made report for the municipality, tax, tourism and labour in one place, each with when it is due and whether it is done | The owner's own wish | building (built, not on main) (claude/segments): `/compliance/reports` |
| E92 | A rule changed: who it concerns, which of our settings or papers, and from which day | No owner can read every circular | building (built, not on main) |
| E93 | Walk round with the phone: each sign, paper and date that must hang on the wall, checked with a photo | Ready before the inspector comes | building (built, not on main) (claude/x-business): `/compliance/walk`, not yet on main |
| E94 | Renewals in the cash forecast: licences, visas and permits with what they cost | Never a surprise | building (built, not on main) (claude/x-team): on `/money/cash-flow` |

## Nights, beach and events

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E95 | Last call: tables told in time, the bar closes by itself at the licensed hour | Licence kept safe | building (built, not on main) (nightlife) |
| E96 | Safe way home: a taxi offered with the bill after drinks, and "leave the car here" | Care, and zero alcohol behind the wheel | building (built, not on main) (nightlife): the venue’s own taxi number at the till and on the car page; no taxi company connected |
| E97 | Cloakroom by code: no paper tickets, bag and coat found at once | Quick at four in the morning | building (built, not on main) (nightlife) |

## Running it

| # | Extra | Why a venue pays for it | State |
| --- | --- | --- | --- |
| E98 | Fire drill for the system: ten minutes of practice without internet or without the card machine | Nobody panics on the real day | idea |
| E99 | Any phone becomes the spare till in a minute, and stops being one when the till is back | Never closed by a broken screen | building (built, not on main) |
| E100 | Take it back: any setting changed in the last day can be undone, with who changed what | Nobody is afraid to touch it | building (built, not on main) |
