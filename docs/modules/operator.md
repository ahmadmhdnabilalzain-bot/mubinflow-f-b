# Operator

The console of the business that sells the system, and what a Company sees of its own account with it. Cloud only, except the licence.

## What it does

| Part | Place |
| --- | --- |
| Own sign-in of the seller's staff (owner, sales, support), second step required | `/operator/login`, `application/sign-in.ts`, `staff.ts` |
| Customers with branches, venue servers, backups and what needs attention | `/operator`, `application/customers.ts`, `problems.ts` |
| Plans, prices, subscriptions, trial, pause, late payment, notice of a stop | `application/subscriptions.ts`, `domain/account.ts` |
| The one place that refuses what an account does not allow | `application/gate.ts` |
| Invoices with VAT, payments, credit notes | `application/billing.ts` |
| Support access, read only, with a list of what was looked at | `application/support.ts` |
| Signed licence of a venue server | `application/licence.ts`, `domain/licence.ts` |
| Export of everything, closing an account | `application/export.ts`, `leaving.ts` |
| Messages to all customers and the status page | `application/notices.ts`, `/status` |

## Starting it

1. `node apps/api/src/cli.ts operator-owner you@company.ae Name` on the cloud prints a first password. From then on new companies start on a trial. An installation with no seller account never limits anything.
2. Sign in at `/operator/login`, set up two-step sign-in, then fill in "Our business" and choose the sign-in under "Our books". That makes the seller a Company of its own: its invoices, VAT return and ledger are the product's.

## Resellers

The seller adds a reseller with its first owner (`/operator/resellers`). A reseller is the same console under its own name, limited to the customers it signed up: every customer action goes through one lookup in `application/customers.ts`. It has its own people, price list, support contact and, once it fills in "Our business", its own books: its customers are invoiced from its own company, under its own tax number. Trial length, the price of a pause, messages to everybody and the licence key stay the seller's. Ending a reseller closes its accounts and moves its customers to the seller.

What a reseller owes the seller is not modelled: no wholesale price and no invoice to resellers. A reseller can price or give trials as it likes.

## What an account allows

Changes apply when a business day starts, never during service, and are announced ahead.

| State | When | Effect |
| --- | --- | --- |
| Trial, 30 days | new Company | Everything |
| Trial over | 7 days after | Office limited. 30 days later: no new Orders |
| Invoice unpaid | 14 days after due | Office limited. Selling never stops by itself |
| Pause, at most 120 days a year | from the chosen day | No new Orders, ends when the owner says. The days taken are given back on the next invoice |
| Announced stop | at least 14 days' notice | No new Orders |

"Office limited" means stock, purchasing, ledger, rota, staff, payroll, campaigns and new branches cannot be changed. Selling, booking, food safety, clocking in, reading and export stay. "No new Orders" lets open ones be added to and paid.

## Decisions

- `contracts/src/operator/features.ts` puts every endpoint and page in one of two lists: a feature, or every plan. `plan-lists.test.ts` fails when a new one is in neither.
  Every plan: selling, menu, tables, payments, tax, devices, setup, the owner's home and the system's own pages. Start adds stock and food safety; Restaurant adds bookings, guests, phone, staff, reports and buffets; Complete adds accounting, payroll and delivery. Nightlife, delivery, hotel, catering, bakery, café/canteen and groups can be added to any plan, and are charged at the branches of that kind (once if there is none). Prices are in `operator.plan`.
- A new order is refused in one place, `services.newOrder`, asked by `openOrder`. Every way of selling that opens an order is covered; moving items to a free table is not a new order.
- A subscription keeps the price agreed. Invoices are in advance. A branch added mid-period is charged from the next one; a change of plan is settled by the day on the next invoice; a closed branch is charged while it still sold since the last one, and opens no new orders.
- Payment is by transfer, cheque, cash or a link sent by hand, and is recorded by the seller. No card details anywhere.
- The seller's tables are visible only to work across companies (row-level security). Invoice and note of the charge are written in one transaction.
- Support is a read-only session of the Company's own screens. It never opens guest health records, pay, identity documents or the export (allergy warnings on open orders do show, as to the kitchen), and reads the cloud's copy of a venue.
- Licence: signed with Ed25519, good for 90 days, renewed daily while connected. An old one warns from day 30 offline and limits the office after day 120. It never stops selling.
- Closing an account forgets guests and removes logins. Invoices, books, stock and pay records stay.

## What needs attention

Besides servers, backups and money, the list says when a customer has asked support in (with the reason on its page), is leaving (with the day), or when a new version did not start on a venue's computer (read from the update results the venue sends, through `upkeep`). A closed account shows the day it closed and asks for nothing.

## Open

- Deleting what was kept once the legal years have passed is not automated.
- Closing leaves staff files, supplier contacts, messages of unknown numbers and connection secrets in the database.
- The export is built in memory: fine for one restaurant's years, not for a large group with many photos.
- One cloud process is assumed for the status page's figures, as for sync.
- A server without any cloud is not limited until a licence file is loaded on it. Until then every screen says it has no licence; selling never stops for that.
- No card or online payment of the subscription, no reminder by email.
- With a plan without guests, the till's guest search says it is not included instead of hiding.
- Catering events that are invoiced without an order are not stopped on a stopped account.

## Reminders

Each morning the cloud notes what an owner should hear about (the account's own warnings: trial ending, invoice due, office work or new orders about to stop), a week ahead and again the day before. Each is noted once. It goes by email and by WhatsApp from the books of whoever sells to that customer, so the seller (or reseller) sets its books sign-in under "Our business", signs in there, and connects email (Purchasing) and WhatsApp (Inbox). Without either, that way is skipped and the banner in the product is what remains. WhatsApp uses the inbox's `staff_alert` text; a text of its own would read better and must be approved by Meta.

## Promises and resellers

- The seller (or a reseller, for its own customers) may state hours to answer something urgent and anything else; they show with the support contact. Empty means nothing is promised. A running target shows on `/status`, where announced work outside opening hours is counted apart and emergency work counts as down time.
- A reseller's share is noted on each invoice it writes, so a new share never changes what is already owed. The seller invoices it from its own books when it chooses (Resellers, Account) and marks it paid; a credit given to a customer comes off the next invoice.

## Rules that changed (E92)

The seller writes a note under Messages: text in both languages, the official source and its date, the day it applies, emirates and kinds of venue (none means all), and the areas it touches. Each branch concerned sees it under Settings, Rules that changed, with links to those screens, and confirms by name; a changed text must be confirmed again. The morning schedule says once inside the app that something is unread. Cloud only: a venue server does not hold the notes. Nothing is checked automatically against a venue’s own values.
