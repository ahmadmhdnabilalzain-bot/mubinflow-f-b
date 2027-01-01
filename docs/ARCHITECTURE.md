# Architecture

Technical companion to [PLAN.md](PLAN.md). Terms are defined in [GLOSSARY.md](../GLOSSARY.md).

## What the design has to satisfy

| Need | Target |
|---|---|
| Same product in the cloud and on a small server in the venue | One codebase, one container image, configuration only |
| Selling must not stop | Till keeps taking orders and cash when the internet drops |
| Speed at the till | Add an item in under 100 ms; kitchen sees the order in under 1 s |
| Money is never wrong | Integer fils, one tax engine shared by till and server, documents never edited |
| Companies never see each other's data | Enforced in the database, not only in the code |
| Load per Branch | About 1,500 Orders a day, 30 devices, peaks of 5 Orders a minute |
| Simple to install and support | Two containers (app and PostgreSQL); no Redis, no Kafka, no Kubernetes |

## Shape

```
  Phones (table QR)     Till / waiter tablets     Kitchen screens     Owner's laptop or phone
         │                       │                       │                       │
         └───────────────┬───────┴───────────────┬───────┴───────────────────────┘
                         │ HTTPS + live updates  │
                 ┌───────▼───────────────────────▼───────┐
                 │  App server (modular monolith)        │
                 │  one module per business area         │──► adapters: payment gateway, e-invoice
                 │  background jobs in the same image    │    provider, aggregators, WhatsApp/SMS/
                 └───────────────────┬───────────────────┘    email, image sources, accounting export
                                     │
                              PostgreSQL + file storage
                                     │
                 ┌───────────────────▼───────────────────┐
                 │  Device bridge (in the venue)         │──► printers, cash drawer, card terminal,
                 │                                       │    scale, customer display
                 └───────────────────────────────────────┘
```

## Stack

| Layer | Choice | Why, and what was given up |
|---|---|---|
| Language | TypeScript everywhere, strict | The till and the server run the same tax and cost code, so they cannot disagree |
| Server | Fastify, one deployable split into modules | A single process is installable on a venue's mini PC. Microservices would make that impossible |
| Validation and API contract | Zod schemas in a shared package, OpenAPI generated from them | One definition for server, screens and future partner API |
| Database | PostgreSQL with row-level security, Drizzle for queries and migrations | Strong transactions for money and stock; runs the same in both hosting modes |
| Background jobs | pg-boss (queue inside PostgreSQL) | No extra server to install. Revisit past roughly 1,000 Branches |
| Live updates | WebSocket, fed by PostgreSQL LISTEN/NOTIFY | Same reason |
| Screens | React, Vite, Tailwind; installable web apps | One build runs on iPad, Android, Windows and phones |
| Tests | Vitest, real PostgreSQL for module tests, Playwright for full journeys | Money and stock rules are not tested against mocks |

## Folder tree

```
mubinflow-f-b/
├── apps/
│   ├── api/                       server
│   │   └── src/
│   │       ├── modules/<module>/
│   │       │   ├── domain/        rules; no database, no HTTP
│   │       │   ├── application/   use cases, one per file
│   │       │   ├── infrastructure/ tables, queries, external adapters
│   │       │   ├── http/          routes
│   │       │   └── index.ts       the only file other modules may import
│   │       ├── platform/          database, auth, events, jobs, files, config
│   │       └── main.ts
│   ├── console/                   owner and manager screens
│   ├── pos/                       till, waiter tablet, kitchen and customer displays
│   ├── guest/                     table QR menu, ordering, payment, reservations
│   ├── operator/                  your own screens: Companies, plans, support
│   └── bridge/                    device bridge for printers, drawer, terminal, scale
├── packages/
│   ├── core/                      money, tax and fees, costing, units, loyalty, visit rhythm
│   ├── contracts/                 Zod schemas and types shared by server and screens
│   ├── ui/                        design system, Arabic right-to-left, charts
│   ├── i18n/                      English and Arabic text
│   ├── dish-library/              well-known dishes, pictures, allergens, starter recipes
│   └── uae-rules/                 fees, compliance items, safety logs by emirate, as dated data
├── deploy/                        container image, cloud and on-site installs, backup
├── e2e/                           full journeys in a real browser
└── docs/
```

Screen apps follow Feature-Sliced Design: `app / pages / widgets / features / entities / shared`.

## Modules

| Module | Owns | Listens to |
|---|---|---|
| identity | Companies, Branches, users, roles, PINs, devices, audit trail | |
| catalog | Brands, menus, Menu Items, Modifiers, combos, price rules, pictures, availability | stock.depleted |
| floor | Floors, tables, QR codes, reservations, waitlist, guest list, Minimum Spend | order.* |
| ordering | Orders, Courses, Kitchen Tickets, Checks, discounts, voids | payment.captured |
| payments | Payments, tips, deposits, Tabs, gift cards, Shifts, cash counts, settlement matching | check.closed |
| tax | Fee Profiles, Tax Invoices, Credit Notes, e-invoice sending, VAT return | check.closed |
| guests | Guest Profiles, Preferences, consent, loyalty, Visit Rhythm, campaigns, feedback | invoice.issued |
| stock | Ingredients, Recipes, Batches, counts, waste, transfers, Reorder Levels | invoice.issued, goods.received |
| purchasing | Suppliers, price lists, purchase orders, Goods Receipts, Supplier Bills | stock.low |
| ledger | Accounts, journal, expenses, cash flow, payables, receivables, bank matching | invoice.issued, bill.posted, payroll.run, and others |
| people | Staff, rota, attendance, leave, payroll, wage file, commissions | |
| compliance | Compliance Items, Safety Logs, inspections, incidents, traceability | goods.received |
| channels | Aggregators, own delivery, drivers, statement matching | order.* |
| insights | Dashboards, menu engineering, forecasts, alerts, scheduled reports | all |
| operator | Plans, licences, support access, usage | |

### Rules between modules

1. A module reads and writes only its own tables. It uses another module through that module's `index.ts`, or by reacting to its events.
2. Events are saved in the same transaction as the change that caused them, then delivered by a background worker. A crash cannot lose a stock deduction or a ledger entry, and every handler is safe to run twice.
3. `packages/core` has no dependency on the database, the network or the clock. Time is passed in.

## Decisions that are hard to change later

**Money** is a whole number of fils. Ingredient unit costs are stored with six decimals, because a gram of salt costs less than one fils. Rounding happens once, at the level the tax rules require.

**Fees and taxes are data, not code.** `packages/uae-rules` holds dated rules. When an emirate changes a fee, the old rule gets an end date and a new one is added, so old invoices still recalculate correctly.

**Invoices, payments, stock movements and journal entries are only ever added.** Corrections are new records. Stock on hand and account balances are totals of those records.

**Recipe cost is frozen on the Order Line when it is sold.** A new Supplier Bill changes future margins, not last month's.

**Every command from a device carries its own ID.** Sending it twice has the effect of sending it once. This is what makes offline tills and bad Wi-Fi safe.

**Business Day is stored on every sale**, with the Branch's own closing hour, so nightclub nights report correctly.

**Row-level security** uses the Company ID set on each database connection. On-site installs use the same mechanism with one Company.

**Each Company is the merchant of record with its own payment gateway account.** The system starts and confirms payments but never holds, pools or splits the money. Holding it would bring the platform under Central Bank licensing. Gift cards and credit are usable only at the Company that issued them, for the same reason.

**E-invoices go through an accredited provider** behind one `EInvoiceProvider` interface. We do not seek accreditation ourselves.

**Every picture carries its origin**: own photo, enhanced own photo, licensed photo or AI image. The channels module refuses to send AI images to Aggregators that ban them.

## Open until the owner answers

| Question | What it changes |
|---|---|
| Does a venue's own server also sync with the cloud? | If yes, every record needs a globally unique ID, a change log and conflict rules from the first migration, and the operator console manages both kinds of install. If no, the two modes only share code |
| What stands on the cashier's counter first? | Android needs a thin native shell for the built-in printer, drawer and terminal. Windows or iPad needs the separate device bridge first |
| Who are the first customers? | Which stage 2 packages start first, and which emirate's rules are verified first |

## Security and privacy

- Owners and managers: password plus second factor. Floor staff: PIN on a registered device only.
- Permissions are checked per action (void after firing, discount above a limit, open drawer, see cost). Sensitive actions need a manager's PIN and are written to an audit trail nobody can edit.
- Card numbers never touch the system; payment pages and terminals belong to the gateway.
- Allergies are health data: stored with recorded consent, visible only to roles that need them, exported or erased on request.
- Table QR codes are signed and can be reissued. An Order from a table QR can require staff to accept the first one, which stops prank orders from a photographed code.
- Secrets are encrypted per Company.
- Cloud data is hosted in a UAE region by default. No blanket residency rule was found, but allergy notes may count as health data, which the law restricts.
- Food-safety records carry user, device and server time for creation and every change, because Dubai Municipality accepts digital records only on that basis.

## Testing and definition of done

A work package is finished only when all of these pass and the output is attached:

1. Type check and lint with no warnings
2. Unit tests for every rule in `domain/` and `packages/core`, including worked UAE tax examples
3. Module tests on real PostgreSQL, including one that proves another Company cannot read the data
4. Playwright journey for each screen, in English and in Arabic
5. Accessibility check on each screen

## What to revisit as it grows

- Move reports to a read replica when they slow the till
- Move the job queue out of PostgreSQL
- Split channels (Aggregators) into its own service, since its traffic is bursty and depends on outside parties
