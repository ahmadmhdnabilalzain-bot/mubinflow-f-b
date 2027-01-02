# MubinFlow F&B

The single system a UAE food and beverage business runs on: selling, cooking, stock, suppliers, guests, staff, money and compliance. Every document, screen and database table uses the words below.

## Language

### Business structure

**Company**:
The legal entity that subscribes to the system and holds the Tax Registration Number (TRN).
_Avoid_: Tenant, client, account, merchant

**Brand**:
A name guests know, with its own menu and look. One Company can run several Brands, including several from one kitchen.
_Avoid_: Concept, restaurant

**Branch**:
One physical location with its own trade licence, stock, tables, tills and fees. A Branch has one or more Venue Types.
_Avoid_: Outlet, store, site, location

**Venue Server**:
A computer in a Branch that runs the system for that Branch and goes on working without internet. A Branch without one runs in the cloud.
_Avoid_: Local server, node, box

**Venue Type**:
What kind of business a Branch is: restaurant, café, bar, nightclub, lounge, shisha café, cloud kitchen, bakery, food truck, catering. It decides which features are switched on.

**Operator**:
The business that sells this system to Companies.
_Avoid_: Admin, super admin, vendor

### Selling

**Order**:
Everything one party asks for, from first item until it is settled. It belongs to a Branch and comes through one Channel.
_Avoid_: Ticket, transaction, sale

**Channel**:
Where an Order comes from: waiter, counter, table QR, takeaway, own delivery, an Aggregator, or phone.

**Order Line**:
One Menu Item on an Order with its chosen Modifiers, quantity, seat and notes.

**Course**:
A group of Order Lines meant to be served together (starters, mains). Courses can be held and then fired.

**Kitchen Ticket**:
The part of an Order that one Station has to prepare.
_Avoid_: KOT, docket, chit

**Station**:
A place that prepares items: grill, cold kitchen, bar, pastry, shisha.

**Check**:
What a guest at a table owes. One Order can be split into several Checks.
_On screens_: Bill, as staff and guests say it. _In code and tables_: Check (`bill` only in the name of what is printed or shown before paying).
_Avoid_: Bill for what you owe a supplier; that is a Supplier Bill.

**Tax Invoice**:
The legal document issued when a Check is settled. It is numbered, never edited and never deleted; mistakes are corrected with a Credit Note.
_On screens_: Tax invoice on the paper itself; staff and guests may also read Receipt for the copy they are handed.
_Avoid_: Receipt or bill in code and tables.

**Credit Note**:
The legal document that reverses all or part of a Tax Invoice.
_Avoid_: Refund (a refund is the money going back, not the document)

**House Account**:
A company that may pay later, with a credit limit. Shown on screens as a customer account.
_Avoid_: Client, debtor

**Shift**:
One person's time on one till, from opening float to counted cash.
_Avoid_: Session

**Business Day**:
The trading day a sale belongs to. It can end after midnight, so a 2 a.m. nightclub sale belongs to the night before.

**Tab**:
An Order left open for a guest at a bar, usually with a card or deposit held.

**Minimum Spend**:
The amount a booked table must reach. The Deposit counts towards it, and any shortfall is charged.

### Menu

**Menu Item**:
Something a guest can order, with a price per Channel, names in Arabic and English, allergens and a picture.
_On screens_: Dish or Drink, as staff say it. _In code and tables_: Menu Item.
_Avoid_: Product, SKU

**Modifier**:
A choice that changes a Menu Item (size, extra cheese, no onion). It can change price, recipe and allergens.
_Avoid_: Add-on, option, variant

**Dish Library**:
The built-in collection of well-known dishes and drinks. Each has a ready name, picture, allergens and starter Recipe that a Company copies into its own menu.

### Stock and cost

**Ingredient**:
Anything bought or prepared that goes into a Recipe, including packaging.
_Avoid_: Raw material, product, inventory item

**Recipe**:
The quantities of Ingredients that make one portion of a Menu Item or one batch of a Prep Item.
_Avoid_: BOM, formula

**Prep Item**:
An Ingredient made in the kitchen from its own Recipe, such as sauce, dough or marinated chicken.
_Avoid_: Sub-recipe, semi-finished good

**Yield**:
The usable share of an Ingredient after trimming, peeling or cooking.

**Supplier Bill**:
What a supplier charges for a delivery. Its prices feed Ingredient Cost.
_Avoid_: Bill, purchase invoice

**Goods Receipt**:
The record of what actually arrived: quantity, temperature, batch and expiry.

**Ingredient Cost**:
The cost per unit that the Costing Method gives for an Ingredient today.

**Costing Method**:
How Ingredient Cost is worked out: last Supplier Bill, average of the last N Supplier Bills, or weighted average of stock on hand.

**Batch**:
A quantity of one Ingredient received or prepared together, with one expiry date.

**Reorder Level**:
The quantity below which the Branch is told to order more.
_Avoid_: Threshold, par level

**Theoretical Usage**:
What Recipes say should have been used for the Orders sold. Compared with counted stock, the difference is the Variance.

### Guests

**Guest**:
A person who eats or drinks. A Guest can be anonymous.
_Avoid_: Customer, client, user

**Guest Profile**:
A known Guest: phone, Preferences, visits, spend and consent.
_Avoid_: Account, member

**Preference**:
Something the system applies or warns about for a Guest Profile, such as "no onion" or "nut allergy". An allergy is a safety warning, not a wish, and is always shown to the kitchen.

**Visit Rhythm**:
The usual number of days between a Guest Profile's visits. A guest counts as Slipping when they are well past their own rhythm, not past a fixed number of days.

**Reservation**:
A Guest's agreed arrival at a Branch: time, party size, and optionally tables and a deposit.
_On screens_: Booking or Reservation.
_Avoid_: Booking in code and tables, except where a module keeps its own copy of what reservations announced (`inbox.booking`).

**Conversation**:
All messages with one Guest in one messaging channel, such as WhatsApp. It can lead to Reservations and Orders.
_Also_: a chat is the automatic question-and-answer exchange inside a Conversation (`inbox.chat`), and a thread is the row that holds a Conversation (`inbox.thread`).
_Avoid_: Chat or thread on screens for a Conversation.

**Call**:
One phone call to or from a Branch, matched to a Guest Profile by number.

### Money and compliance

**Fee Profile**:
The set of fees and taxes a Branch must charge, their rates, what each is calculated on, and their order. It depends on the emirate and on whether the Branch is inside a hotel.

**Aggregator**:
A third-party delivery marketplace that sends Orders and keeps a commission.
_On screens_: Delivery app.

**Net Profit per Item**:
Selling price minus VAT, fees, Ingredient Cost, packaging, commission and payment cost.

**Compliance Item**:
A licence, permit, certificate, training or contract that a Branch or staff member must hold, with an expiry date.

**Safety Log**:
A food-safety record made on a schedule: temperatures, cleaning, pest control, oil.

## Arabic

One word for one thing on every screen and paper, in natural Gulf business Arabic. `apps/web/src/shared/i18n/words.test.ts`
reads this table and fails on a word from **Not**, unless the English text says one of the words in **Unless English says** (a name ending in
`:` excuses a whole module).
Where **Write** carries a shadda (ّ), the word is written with it. Digits are 0-9, as on UAE receipts.

| English                                   | Write             | Not                  | Unless English says                                  |
| ----------------------------------------- | ----------------- | -------------------- | ---------------------------------------------------- |
| Company                                   | الشركة            |                      |                                                      |
| Brand                                     | العلامة التجارية   | ماركة                |                                                      |
| Branch                                    | الفرع             | منفذ                 | outlet, port                                         |
| Venue Server                              | خادم الفرع        |                      |                                                      |
| Guest                                     | الضيف             | زبون، زبائن          |                                                      |
| Customer (account or Operator's customer) | العميل            | عميل، عملاء           | customer, client, account                            |
| Order                                     | الطلب             | أوردر                |                                                      |
| Check (what a table owes)                 | الحساب            |                      |                                                      |
| Tax Invoice                               | الفاتورة الضريبية |                      |                                                      |
| Credit Note                               | الإشعار الدائن     |                      |                                                      |
| Kitchen Ticket                            | طلب المطبخ        | تذكرة، تذاكر         | nightlife:, ticketed, event, admission, pass, flight |
| Station                                   | المحطة            |                      |                                                      |
| Waiter                                    | النادل            | جرسون، كابتن         |                                                      |
| Till                                      | جهاز البيع        |                      |                                                      |
| Shift                                     | الوردية           | مناوبة، مناوبات      |                                                      |
| Menu Item                                 | الصنف             | منتج                 | product, plastic, banned                             |
| Modifier                                  | الخيار            |                      |                                                      |
| Recipe                                    | الوصفة            |                      |                                                      |
| Ingredient                                | المكوّن            |                      |                                                      |
| Supplier                                  | المورّد            |                      |                                                      |
| Discount                                  | الخصم             | تخفيض، تخفيضات       | happy hour                                           |
| Refund                                    | الاسترداد          | استرجاع              |                                                      |
| Void                                      | الإلغاء            |                      |                                                      |
| Deposit                                   | العربون           | وديعة                |                                                      |
| Staff                                     | الموظفون          | طاقم                 |                                                      |
| Booking                                   | الحجز             |                      |                                                      |
| Delivery to a guest                       | التوصيل           | دليفري               |                                                      |
| Phone                                     | الهاتف            | تليفون، موبايل، جوال | truck, mobile                                        |
| Password                                  | كلمة المرور       | كلمة السر            |                                                      |
| Email                                     | البريد الإلكتروني  | إيميل                |                                                      |
| Supplier Bill                             | فاتورة المورّد     |                      |                                                      |
| Receipt (the guest's copy)                | الإيصال            |                      |                                                      |
| Till drawer                               | درج النقد         |                      |                                                      |
| Cash                                      | النقد             |                      |                                                      |
| Tip                                       | الإكرامية          |                      |                                                      |
| PIN                                       | الرمز السري       |                      |                                                      |
| Menu                                      | قائمة الطعام      |                      |                                                      |
| Takeaway                                  | سفري              |                      |                                                      |
| Driver                                    | السائق            |                      |                                                      |
| Delivery app                              | تطبيق التوصيل     |                      |                                                      |
| Card machine                              | جهاز البطاقات     |                      |                                                      |
| Computer                                  | الكمبيوتر         |                      |                                                      |
| Tablet                                    | الجهاز اللوحي     |                      |                                                      |
| Floor plan                                | مخطط الصالة       |                      |                                                      |
| Stock count                               | الجرد             |                      |                                                      |
| Waste                                     | الهدر             |                      |                                                      |
| Purchase order                            | أمر الشراء        |                      |                                                      |
| Store room                                | المخزن            |                      |                                                      |
| Gift card                                 | بطاقة هدية        |                      |                                                      |
| Plan (subscription)                       | الباقة            |                      |                                                      |
| Manager                                   | المدير            |                      |                                                      |
| Sign in                                   | تسجيل الدخول      |                      |                                                      |

## How both languages are written

English:

- Short, plain sentences in British spelling. A button names the action: "Save", "Send to kitchen".
- One word for one thing, the word of this glossary. On screens a Check is a "bill" and a Menu Item is a "dish", "drink" or "item".
- An error says what happened and what to do next.

Arabic:

- Natural Gulf business Arabic, written the way an owner in Dubai or a cashier would say it, not translated word for word.
- A button is a verbal noun (حفظ، إضافة، إرسال). An instruction speaks to one person (اختر، اكتب، اضغط), never a group (اختاروا).
- A guest is addressed politely: يرجى…
- What a guest owes is الحساب. فاتورة is only a Tax Invoice (الفاتورة الضريبية) or a Supplier Bill (فاتورة المورّد).
- A counted word has its forms: zero, one, two, 3-10 (few), 11-99 (many), other. Verbs and adjectives agree in gender and number.

## Relationships

- A **Company** has many **Brands** and many **Branches**; a **Branch** can serve several **Brands**
- An **Order** has many **Order Lines**, is prepared through one or more **Kitchen Tickets**, and is settled through one or more **Checks**
- A settled **Check** produces exactly one **Tax Invoice**; a **Tax Invoice** can have many **Credit Notes**
- A **Menu Item** has at most one current **Recipe**; a **Recipe** uses **Ingredients**, some of which are **Prep Items** with their own **Recipe**
- A **Supplier Bill** sets new prices for **Ingredients**, which changes the **Ingredient Cost** of every **Recipe** that uses them, but never the recorded cost of past **Orders**
- An **Order** can be linked to one **Guest Profile**
