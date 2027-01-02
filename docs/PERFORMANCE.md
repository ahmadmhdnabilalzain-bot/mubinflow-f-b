# Speed and load

What was measured, on what, and what it showed. Every number can be taken again with the commands beside it.

## The machine

4 × Intel Xeon at 2.30 GHz, 16 GB, Linux, Node 22, PostgreSQL 16 with its default settings (128 MB shared buffers,
100 connections). The load generator runs on the same machine as the server and the database and takes part of the
processors, so a real installation has more room than these numbers show. Not measured on a real venue PC, a real
phone or a real network.

## A busy evening: 30 branches, 15 screens each

`pnpm build && node scripts/load.ts` (options at the top of the file).

450 screens hold their live connection and read again what they show, as the pages do. In each branch 5 parties a minute
arrive (150 orders a minute in all, above the design peak for one branch and all branches at once), 4 in 10 order from
their own phone, which asks every 6 seconds what changed. The kitchen screens bump every ticket, everybody pays, and
about 1 in 12 writes is sent twice at the same moment, as on a bad line.

Two paces, 5 minutes each. "5 a minute" is the design peak of one branch held by all 30 at once. "3 a minute" is a
day of about 1,500 orders in each branch.

| 30 branches, 450 screens | 5 parties a minute | 3 parties a minute | Before, at 5 |
| --- | --- | --- | --- |
| Requests a second | 221 | 142 | 286 |
| Slowest 5%: guest sends an order | 1,013 ms | 183 ms | 4,229 ms |
| Slowest 5%: take payment | 964 to 988 ms | 203 to 213 ms | 4,035 to 4,124 ms |
| Slowest 5%: send dishes to the kitchen | 839 ms | 191 ms | 3,951 ms |
| Slowest 5%: kitchen screen | 726 ms | 110 ms | 3,937 ms |
| Slowest 5%: any operation | at most 1.0 s | at most 213 ms | up to 4.2 s |
| Half of all requests faster than | 60 to 360 ms | 10 to 80 ms | about 2 s |
| Announcements waiting at most | 746, oldest 22 s | 10, oldest 0.5 s | 8,012, oldest 211 s |
| Server: memory, processor | 420 MB, 83% of one | 400 MB, 52% of one | 475 MB, 88% of one |
| Database: memory, processor | 420 MB, 113% of one | 412 MB, 71% of one | 332 MB, 126% of one |
| Database time in the run | 128 s | 55 s | 153 s |

Nothing was lost or done twice in any run: every accepted dish on its order once, every paid order invoiced once for the
money taken, invoice numbers without gaps in every branch, payments equal to invoices, an even trial balance, every
invoice in the books, no announcement given up. Writes sent twice on purpose (150 to 176 a run) happened once.

**At 5 a minute one server process is near its limit on this machine**: it keeps up, but answers take up to a second
and background work (invoices, books) runs some seconds behind. 3 a minute is comfortable. The database is not the
limit; the one Node thread is, and most of its work is the screens reading again after each change.

The "before" run used the same script without three things added since: screens reading once at a time, food served
ticket by ticket, and guest calls announced apart. Read it as the size of the problem, not as an exact pair.

## A venue's own server

`node scripts/venue.ts`

One branch, 30 screens, on a cloud and a venue server linked by a cable the script pulls out. The machine has the 4
processors of the small PC meant for a venue; its memory was not capped at 8 GB, the peaks below are far under it. The
database figures include the cloud's database, which shares this PostgreSQL.

| | Evening, connected | A day with the line out |
| --- | --- | --- |
| Pace | 8 parties a minute, 5 minutes | 1,524 parties in 26 minutes, about 12 times the design peak |
| Slowest 5% of any operation | 468 ms (15 cash payments), the rest under 340 ms | 105 to 670 ms |
| Announcements waiting at most | 4, oldest 0.4 s | 16, oldest 1.0 s |
| Venue server memory | 380 MB | 422 MB |
| PostgreSQL memory | 470 MB | |

After the day 110,214 changes waited. With the line back **the cloud had everything after 78 seconds**. Both servers then
held the same number of orders, lines, bills, tickets, payments, invoices, invoice lines and journal entries and lines,
both passed every check listed above, and no change was lost to a conflict. The venue server had its first copy of the
company in under a second (a new company; a large one takes longer and was not measured). The demo venue books no
stock movements in this test, so their sync is not covered by it.

## Two years of a busy venue

```
MF_DATABASE_URL=…/mubinflow_demo MF_ADMIN_DATABASE_URL=…/mubinflow_demo pnpm db:migrate && pnpm seed
node scripts/history.ts --from mubinflow_demo --to mubinflow_history
node scripts/slow.ts            # add --queries to see where a slow read spends its time
```

The history is the demo's week copied 104 times, 8 times each week: 137,000 orders and invoices, 19 million rows,
7.6 GB. It is made for measuring: card money is paid out and VAT returns are filed as a real venue would have, stock on
hand stays as the demo left it.

`scripts/slow.ts` calls every read of the contract as the owner, on the server. It timed 205 of the 215: **204 answer
within 300 ms**, the slowest of them in about 240 ms (the inbox's unread count and list). The one over is a file rather
than a page: the journal export for a month, 495 ms for 3 MB. Not timed: 8 that open a record the history has none of
(a payslip, a recipe, a credit note and the like) and 2 that refuse in the state the data is in. Before:

| Read | Before | After |
| --- | --- | --- |
| Payouts from card companies | 8,156 ms | 44 ms |
| Am I making money | 3,678 ms | 141 ms |
| Cash forecast | 1,503 ms | 115 ms |
| One ingredient | 1,052 ms | 114 ms |
| What to order | 764 ms | 73 ms |
| Stock list | 720 ms | under 100 ms |
| Statements | 696 ms | 44 ms |
| Ledger lines, budget, money | 430 to 620 ms | under 100 ms |
| A bill being paid, deposits | 380 to 400 ms | under 100 ms |
| VAT return | 379 ms | 175 ms |

The main cause, worth knowing before writing a query: the row policies read `company_id = mine or I am the system`, and
because of that `or`, PostgreSQL does not use an index that starts with `company_id` unless the query names the company
as well. Name `ctx.companyId` in a query over a large table, or index a column that already belongs to one company
(branch, order, account). Account balances come from `ledger.month_total`, kept by a trigger;
`select ledger.recount_months()` works it out again.

### Long lists

Nothing that grows with years is read as a whole to show a page, except where the whole is the point. These answers are
long by design and grow with sales: money lists and their Excel files (4,600 payments, 1.2 MB for a month), a VAT
return's documents (4,700 for a month), the bookings report (5,600 bookings, 3.6 MB for a month), payouts (every payout
ever, 870 kB after two years). They are now sent compressed, about a fifth of the size.

## The web app on a slow phone

`pnpm build && node scripts/web-speed.ts` (needs the demo: `pnpm seed`). Chrome with 400 ms there and back, 1.6 Mbit/s
down, 750 kbit/s up and the processor four times slower; every run a phone that has never seen the page; median of 5.

| | Before | After |
| --- | --- | --- |
| Guest scans a table code and sees the menu | 2.8 s, 117 kB | **2.4 s** (worst 2.5 s), 89 kB |
| Owner opens the sign-in page | 4.0 s, 341 kB | 3.4 to 3.6 s, 254 kB |
| First script of the app, unpacked | 844 kB | 652 kB |

- The shared packages are marked as free of side effects, so the first script no longer carries every module's schemas.
- The frames of the four areas and the inbox count are fetched when first needed; the page being opened is fetched
  beside its frame.
- Scripts have a Brotli copy beside the gzip one; long JSON answers are gzipped. A venue's own network is plain http,
  where browsers take gzip.
- Texts were already loaded only in the language in use. The guest's page carries both of its two small text files:
  fetching the other one later would cost a phone another 400 ms to save 3 kB.

## What was fixed on the way

Faults the load found, each with a test or a measurement behind it. The first venue runs showed what they did: requests
that never answered, then a day on which only 17 orders a minute got through and 4,700 announcements waited.


- **A venue server could stand still for good.** On every order it asked for a second database connection while holding
  one. With 20 such requests at once, all waited for each other until a restart. Signing in and approving with a PIN did
  the same, in the cloud too.
- **Background work fell minutes behind.** Each delivery sorted everything still waiting to find the oldest, so a
  backlog slowed itself down.
- **Every screen read again for every announcement**, also while the last read was still running, and the server did
  all that work. A screen now finishes the read and reads once more.
- The kitchen screen built every ticket finished in half an hour to show 20. The floor and kitchen boards searched whole
  lists once per order, so their cost grew with the square of the open orders.
- The waiters' box of calls was read for every change to any order: three requests in ten.
- A tenth of the server's work at a busy hour was turning timestamps from the database into text.

## What to watch

- One Node process does the work. Before one installation serves more than about 30 busy branches, run more than one
  process for requests, or make each request cheaper: signing the request in takes three database transactions.
- Announcements go to every screen of the branch, and those without a branch to every screen of the company, whether it
  shows that subject or not. Sending them was the largest single part of the profile (a fifth). A screen telling the
  server which subjects it shows would remove most of it.
- A guest's phone asks for the whole menu every 6 seconds. With 100 dishes that is 56 kB before packing.
- The inbox's unread count reads every message of the branch (about 210 ms after two years). It grows with the inbox.
- Waiters who never press "served" leave finished tickets on the kitchen and floor screens, which get slower with each.
