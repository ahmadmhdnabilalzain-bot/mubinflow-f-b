# MubinFlow F&B

One system that runs a UAE food and beverage business. Plan: `docs/PLAN.md`. Design: `docs/ARCHITECTURE.md`. Words: `GLOSSARY.md` (use them in code, screens and tables). Rules of the law: `docs/research/`.

## Done means all of these

1. **Tested**: unit tests for rules, database tests for use cases, a browser journey for screens, in English and Arabic.
2. **Proven**: the commands below were run on the final code and their output is shown. Screens were looked at (`pnpm shots`).
3. **Merged to `main` with every CI check green.** `main` is always what gets deployed.

Anything less is reported as "not done", with what is missing. Never skip, weaken or delete a test to get green.

## Commands

|                                      |                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `pnpm install`, `pnpm db:start`      | Set up. Starts PostgreSQL locally                                                      |
| `pnpm dev`                           | API on 4000, screens on 5173                                                           |
| `pnpm fix`, `pnpm typecheck`         | Format, lint, types                                                                    |
| `pnpm test`, `npx vitest run <path>` | Unit and database tests                                                                |
| `pnpm build && pnpm e2e`             | Browser tests on the production build                                                  |
| `pnpm shots /path ...`               | Pictures of pages in both languages, desktop and phone, in `.data/shots`               |
| `bash deploy/test.sh <image>`        | Installs the product in containers, backs up, restores and updates (`docs/INSTALL.md`) |
| `pnpm db:types`                      | After adding a migration: applies it and regenerates `db-types.ts`                     |
| `pnpm seed`                          | Makes the demo restaurant with weeks of history. `pnpm shots` then uses it             |

Several working copies on one machine: run `bash scripts/workspace.sh <number>` once in each. It writes `.env` with an own database and ports.

## Where things go

`identity` is the finished example. Copy its shape.

| Part                               | Place                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API contract: schemas, endpoints   | `packages/contracts/src/<module>/index.ts`                                                                                                                     |
| Events and permissions of a module | `events.ts`, `permissions.ts` beside it. Already collected, no list to edit                                                                                    |
| Rules shared by server and screens | `packages/core` (no database, network or clock)                                                                                                                |
| Tables                             | `apps/api/migrations/NNNN_<module>_<what>.sql`, one schema per module                                                                                          |
| Server code                        | `apps/api/src/modules/<module>/`: `domain` (pure rules), `application` (use cases), `infrastructure` (mapping, outside services), `http/routes.ts`, `index.ts` |
| Screens                            | `apps/web/src/pages/<area>/<page>/{route.ts,page.tsx}`, found automatically. Reusable parts in `features`, `widgets`, `entities`                               |
| Texts                              | `apps/web/src/shared/i18n/locales/<module>/{en,ar}.json`, found automatically                                                                                  |
| Demo restaurant                    | `apps/api/src/demo/`. Add what your module needs to show filled screens                                                                                        |
| Browser tests                      | `e2e/<module>.spec.ts`                                                                                                                                         |
| Notes for the next person          | `docs/modules/<module>.md`, one page: what it does, decisions, what is open                                                                                    |

Modules use each other only through `modules/<other>/index.ts` or events. Never query another module's tables, and add no foreign keys between modules.

## Server rules

- Every use case takes `ctx` (`platform/context.ts`). It is one database transaction for one company. Use `ctx.now`, `ctx.newId()`, `ctx.audit()`, `ctx.emit()`, `ctx.live()`, `ctx.notify()`, `ctx.nextNumber()`, `ctx.setting()`. Never `new Date()` or a second transaction.
- Every table of a company starts with `id uuid`, `company_id uuid` and is registered: `select platform.register_table('stock.ingredient', 'both', false)`. That adds tenant isolation, change tracking and sync. Totals kept for speed are filled by a trigger from append-only rows and registered with sync `'none'`.
- Applied migrations are never edited. Number yours inside your package's range.
- Money is whole fils, quantities are milli base units (g, ml, pc), ingredient unit cost is micro-AED, rates are basis points. Use the helpers in `packages/core`.
- One sale starts from one event: `tax.invoice_issued` carries the whole invoice. Ledger, guests, loyalty and reports build on it. Event shapes in `contracts` are agreements between modules: add optional fields if you must, never change or remove one.
- When two people could change the same thing, lock the row (`forUpdate()`) or the rule (`ctx.lock('name')`) before reading it.
- Invoices, payments, stock movements, journal entries and logs are only added. Mistakes are corrected with new records.
- A row with a `platform.stable_id` is inserted with `onConflict((c) => c.doNothing())` and no columns, or after a `ctx.lock`. With columns PostgreSQL forgives a clash on those only, and the id clashes too when two people do it at once.
- Event handlers can run twice. Make the second run harmless: a unique key on the source event or document.
- A branch can run on its own server and sync with the cloud (`docs/modules/sync.md`). So: recurring work names who runs it (`each: 'company' | 'branch' | 'server'`), unique keys on shared tables include the branch or use `platform.stable_id`, figures filled by event handlers are worked out again with `onArrival([tables], …)`, and a branch never writes `'up'` rows of another branch. Which rows a venue receives depends on their `branch_id`: see the table in `sync.md` before you design tables.
- Work of the whole company that must be done in one place, such as filing a VAT return, is an endpoint with `only: 'cloud'`. A handler checks `runsCompanyWork(ctx)` or `runsThisBranch(ctx)` first (`platform/responsibility.ts`). Addresses for guests start with `services.guestUrl()`.
- Secrets in the database go through `ctx.seal()`, `ctx.unseal()` and `ctx.keyedHash()`. Never use `config.secretKey` for them: every server has another one.
- A record that takes in a private upload, such as a passport scan, calls `protectFile(ctx, fileId, permission)`. Otherwise any colleague with the address can open it.
- Public endpoints carry a `limit`. A module whose records can change on two servers has a `two-servers.test.ts`, like reservations.
- Numbers that come from the law carry a start date and a source, and live in `packages/uae-rules`. When the research says a rule is uncertain, make it a setting that asks.
- Errors: `throw invalid('code', 'Sentence')`. The code gets a text in both languages as `errors.<code>`.

## Screen rules

- Data: `useApi(endpoint, { live: ['topic'] })`, `useAction(endpoint, { refreshes: [...] })`. Forms: `useZodForm(Schema, '<module>', defaults)`.
- Build from `@/shared/ui`. Add a part there only when two modules need it. Colours only by role name (`bg-surface`, `text-ink-soft`). Red (`danger`) is for allergies, voids and losses.
- No text in code. Every text exists in English and natural Gulf-business Arabic. Logical directions only (`ms-`, `pe-`, `start-`), never left or right.
- Till, waiter and kitchen screens: targets at least 56 px (`size="lg"`), no hover-only actions, readable at arm's length.
- Notification "stock.low" shows text `stock:notice.low`. Activity "stock.counted" shows `stock:audit.counted`.
- Lists an owner would want on paper or in Excel get `ExportButton` and `PrintButton`. Imports read the file with `readSheetFile`, let the person match columns, and send rows through the contract.
- Pages in area `print` are bare sheets for paper, such as table cards.
- Plain, short sentences. Name the action on the button. Empty pages say what belongs there and offer the first step.

## Git

Branches come from `main`. Small commits that say why. Never commit secrets, customer data or anything in `.data`.
