# Report: stock and suppliers, the rest (`supply-rest`)

## The menu follows the stock (the owner's request)

Code at `f8ed31c8` (`claude/stage-5` at `aa0b6f43`). Off until a branch switches it on.

**What it does.** A dish or a choice that cannot be made from what is in stock leaves the till, QR, shop and delivery menus, and comes back with the delivery, transfer, batch, count or cancelled order. Reserve, show as sold out or hide, ask first, packaging, never per dish. Of two orders for the last portion one is refused. A person's own "sold out" is never undone; "we do have it" holds until the next delivery or count. Why and since when is shown on the sold-out screen. How it works: `docs/modules/catalog.md`.

**Proof.**

```
$ pnpm lint, pnpm typecheck      clean
$ npx vitest run                 423 files passed, 2 failed; 8 + 1 tests failed (see below)
$ pnpm build                     exit 0
$ pnpm e2e --trace off           334 passed, 5 failed
$ bash deploy/test.sh            24 ok, "All good"
```

- Of the unit failures, one was this branch's (no name for the `catalog` alert group) and is fixed, with `apps/web/src` run again. The other 8 are `shared/i18n/words.test.ts` on other modules' Arabic and fail the same on the untouched base.
- Browser: `identity` (waiter on a till), both `payment-companies` and `payments` "counted dishes ... (ar)" fail the same on the base. `insights` "the period stays" failed once in the full run and passes alone, here and on the base.
- New tests: `apps/api/test/menu-follows-stock.test.ts` (12), `stock/menu-two-servers.test.ts`, `catalog/domain/stock-follow.test.ts`, `e2e/menu-follows-stock.spec.ts`.

**Limits.** Guest phones ask every 6 seconds, so "at once" is up to 6 seconds there. A larger size is not stopped by itself when only it cannot be made. Lines typed but not sent are not counted. Bottles are joined to a dish only by exactly the same name, otherwise by a one-line recipe. Never tried with a real delivery app. The old "ingredient hit zero" path (`catalog.stock_block`) is no longer read.

**Outside stock.** `catalog` (migration 3150, the logic and endpoints), the sold-out and setup screens, three notice kinds. Three old tests in `catalog.test.ts` were rewritten for the new message from stock, with the same intentions.

---

## Fault 274 and the random weeks

| What | Commit |
| --- | --- |
| A change made in two places says which thing, field, both values, who, where and when; "Use this one" | `d6cd5734` |
| A branch on its own server values its shelves as the books do (migration 1364) | `df4cdc9e` |
| What is missing from a short transfer leaves "stock on the way" | `7f7fbbbe`, then the events kept as before |
| Random weeks, checked every night (`apps/api/test/stock-weeks.test.ts`) | `80b4c586` |

Not done in 274: derived records (averages, counts, transfers, balances) have no button and say to change them on their own page; settings held as structures are spelled out with their program names; only a dish price goes through its module, other fields are set directly and logged.

## Release faults 32, 35, 36, 39

| Fault | What happens now | Commit |
| --- | --- | --- |
| 32 delivery sent again after a lost answer | Booked once. A changed form says what was already saved | `a8b34234` |
| 35 waste, staff meal, batch | The same | `d065373d` |
| 36 purchase order, also the suggested one | The same | `d065373d` |
| 39 price unlike the order | Both prices and the difference, one question, the manager is told | `9b70239b` |

Each has a test that fails without the correction and a browser journey. Migrations 1314, 1361, 1362; optional `sendingKey` on the four requests. Also fixed on the way: the delivery note typed at receiving was never sent, a substitute kept the box price as the price of a kilo, and a menu that does not follow stock now costs an order no stock queries.

Proof on `3556026b`, the code as merged with `stage-5`: lint and types clean; vitest 3677 passed, 1 skipped; full browser run 410 passed; deploy test "All good".

## Extras E15 to E19

Built, each with unit and browser tests: today's use (`/stock/today`), spot weighing (`/portion-check`), counting tonight by voice, the supplier watch (`/purchasing/watch`), events and holidays in tonight's order. E16 first overwrote the bakery's weighing page; `b70e94c2` gives it back.

## Earlier on this branch (already reported)

## 1. Branch and last commit

`claude/supply-rest`, code at `6f10d91d`: this branch with `claude/stage-5` merged at `2eb7dab6`. Only this report comes after it. `stage-5` has moved on since; a trial merge has no clashes, but the two together were not tested.

## 2. What a user can now do

Since the lead's last joining:

- A supplier's link ends after 90 days without use and when the supplier is switched off. The supplier reads that it has ended; the owner makes a new one.
- A supplier credit that only corrects a price now lowers what those goods cost (audit 3, fault 30).
- Choose a preferred and a backup supplier on "Compare prices" (7.16.9).
- Weigh an open bottle on the count sheet (7.14.10).
- Decide whether waste, meals, preparation and transfers may go below zero, and have a bill entered late cost again what was sold since its date (7.14.11).
- Consignment goods used and not yet billed show in the books as owed until the bill comes (7.16.10, now `done`). The rebate booking is covered by `rebate-to-books.test.ts`.

## 3. Proof

Run on `6f10d91d`:

```
$ pnpm lint                      no fixes needed
$ pnpm typecheck                 exit 0
$ pnpm db:reset && db:types      no change
$ npx vitest run                 391 files passed, 2 failed; 3009 tests passed, 2 failed
$ pnpm build                     exit 0
$ pnpm e2e --trace off           318 passed
$ bash deploy/test.sh            24 ok, "All good"
```

The two unit failures are not from this branch:

- `security/every-endpoint.test.ts`: four `/api/payments/...` addresses are in no list. It fails the same on untouched `stage-5` at `2eb7dab6`.
- `sync/chaos.test.ts`, one case: PostgreSQL ran out of connection slots under the full run. It passed when run again with the file above.

## 4. Not done

- The payments addresses above, for whoever owns payments.
- Bottle weights are typed; no scale was connected. The newest screens were looked at in English only, beyond the automated page checks.
- A late bill does not re-cost dishes made from a prepared item, or sales of branches other than the bill's. At a venue using the moving average it uses the last average the cloud sent.
- The consignment accrual is at the agreed price without VAT, and is booked by the nightly job, so it is up to a day behind.
- Still never tried for real: bill reader, email, WhatsApp, camera scanner, supplier link over the internet.

## 5. Changes outside `stock` and `purchasing`

| Where | Change |
| --- | --- |
| `packages/core/src/bottle.ts` | `openBottleQty` |
| `ledger` | Account 2015 and the consignment accrual in the nightly stock match (the lead assigned it) |
| `docs/CHECKLIST.md` | Rows 7.14.10, 7.14.11, 7.16.9, 7.16.10 and counts |

Contracts: optional `priceCuts` on `purchasing.supplier_credit_posted`; `belowZero` and bottle weights in stock; `savePreference` and `chosen` in purchasing. Migrations: 1310, 1311, 1359, 1360. No new dependencies.
