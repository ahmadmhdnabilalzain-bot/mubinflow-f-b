# Speed and load: report

## 1. Branch and last commit

`claude/speed`, with `claude/stage-2` merged in (its newest commit, 29b48ad). The last commit is the one that adds this
report; the last change to the product's code is 823fa17.

## 2. What a user can now do

- **A venue server no longer stands still under load.** It could freeze until restarted when about 20 orders were
  changed at once, and signing in with a PIN could do the same in the cloud too. This was there before this package:
  **it should reach `main` soon.**
- A guest's menu appears on a slow phone in 2.4 s (was 2.8 s); the sign-in page in 3.5 s (was 4.0 s).
- After two years of a busy venue, money, stock and payout pages open in a fraction of a second (they took up to 8 s).
- A busy evening in 30 branches runs with nothing lost or done twice. At about 1,500 orders a day per branch every
  operation answers within 0.22 s for 95 of 100 requests.

All numbers, how they were taken and their limits: [docs/PERFORMANCE.md](../../PERFORMANCE.md).

## 3. Proof

Run on 8600e69:

```
pnpm lint       Checked 1001 files in 720ms. No fixes applied.
pnpm typecheck  tsc -p packages/core && ... && tsc -p .   (no errors printed)
pnpm db:types   Wrote apps/api/src/platform/db-types.ts   (no diff)
npx vitest run  Test Files  92 passed (92)
                     Tests  834 passed (834)
pnpm build      ✓ built in 5.26s
pnpm e2e        78 passed (5.9m)
```

After that only `docs/` and `scripts/slow.ts` changed (lint and typecheck run again, clean).

- Load, 30 branches × 15 screens, 5 minutes, at 5 and at 3 parties a minute: all 9 checks of the books passed.
- Venue server, an evening and then 1,524 parties with the line out: 110,214 changes in the cloud 78 s after the line
  came back, all 30 checks passed, no conflicts.
- Two years of data: 205 reads timed, 204 within 300 ms.

## 4. Not done, or only partly

- **30 branches all at their peak at once is at the limit of one server process** on this 4-processor machine: it keeps
  up, 95 of 100 requests within about 1 s, invoices and books up to 22 s behind. The goal of a comfortable evening is met
  at 3 parties a minute, not at 5. Next steps are listed under "What to watch" in `docs/PERFORMANCE.md`.
- **One read is over 300 ms:** the journal export file for a month, 495 ms for 3 MB. It is a download, not a list page.
- **10 reads were not timed:** 8 open a record the history has none of, 2 refuse in the state the data is in.
- **Lists that are long by design** (payments, VAT return documents, bookings report, payouts) still grow with sales.
  They answer within 300 ms but send up to 3.6 MB before packing.
- Not measured: a real venue PC (memory was not capped at 8 GB; peaks were under 1 GB for server and database together),
  a real phone or network, the first copy of a large company to a venue, syncing of stock movements (the load's menu has
  no recipes), delivery apps, nightlife and other parts not in this branch.
- The two-year history is a demo week copied, with payouts and VAT returns filled in, not two years played through the
  application.

## 5. Changes outside platform

This package has no module, so most of it touches others. Each is meant to leave what the system does unchanged.

| Where | What |
| --- | --- |
| ledger | `ledger.month_total` kept by a trigger (1459); balances and profit read from sums; `splitByMonth` in `domain/periods.ts` |
| stock | two queries ask per ingredient; indexes (1340) |
| payments | indexes (2120) |
| ordering | boards grouped instead of searched; kitchen reads only the 20 finished tickets it shows; new live topic `ordering.calls` |
| identity | PIN sign-in and approval use the request's own connection |
| compliance, ledger, people | `followsCloud(services, ctx.tx)` |
| web | layouts and the inbox badge loaded when needed; `shared/api/coalesce.ts`, `refresh.ts`: one read at a time per thing shown |
| shared packages | `"sideEffects": false` |

Platform: migration 0010, `compress.ts`, `timestamp.ts`, delivery loops in `worker.ts`, `services.aside`,
`followsCloud(services, inside?)`. No new dependencies. No event or contract shape changed.

New tools: `scripts/load.ts`, `scripts/venue.ts`, `scripts/history.ts`, `scripts/slow.ts`, `scripts/web-speed.ts`.

## 6. For the lead

- **Migration numbers:** 1340, 1459 and 2120 are at the end of other packages' ranges, because indexes and tables of a
  module cannot be made in 0010 to 0019, which runs before the module exists. Check they do not clash with
  `supply-rest` (1302-1399), `accounts-rest` (1454-1499) and payments.
- **Rule for every package:** never take a second database connection while holding one (`services.db` or `withSystem`
  inside a use case). Pass `ctx.tx`.
- **Rule for queries on large tables:** the row policies' `or` keeps PostgreSQL from using an index that starts with
  `company_id` unless the query names the company. New modules (insights above all) should do so.
- Something that adds to the waiters' box of guests' calls must announce `ordering.calls` as well as `ordering`.
- The security review might want to know that long JSON answers are now gzipped.
- To use the numbers of `pg_stat_statements` I switched it on in this machine's own PostgreSQL. Nothing in the
  repository needs it; the scripts work without.
