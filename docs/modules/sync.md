# Sync

Lets a Branch run on its own server in the venue. It goes on selling without internet, and the cloud gets everything afterwards.

## What it does

| Part | Place |
| --- | --- |
| Connect a server, take a Branch back, look at clashed changes | `application/servers.ts`, page Settings, Venue servers |
| What the cloud does when a venue calls | `application/serve-venue.ts`, `http/node-routes.ts` |
| The venue's side: copy, send, fetch, keep the line open | `infrastructure/cloud-line.ts` |
| Open lines, passing requests to a venue | `infrastructure/venue-connections.ts` |
| Reading and applying changes | `infrastructure/change-log.ts`, `applier.ts`, `0003_sync.sql` |

States of a server: **waiting** (code not used yet), **copying**, **live** (in charge of the Branch), **releasing** (handing it back), **replaced** (the cloud took over while it was away).

## Decisions

- **The venue opens every connection.** It needs no open port and no fixed address.
- **Entries are read only up to a point where no earlier one can still appear.** Entries get their number when written but show up when their transaction ends. Writers hold a shared lock per Company, and a reader lets the ones it sees finish first. So a detail never overtakes the record it belongs to, and nothing is skipped.
- **A transaction travels whole.** A page grows until it ends between two of them, so an invoice never arrives without its lines. Only a job of more than 2,000 rows is cut, and the first copy goes table by table. So a check that looks at several rows, such as "an entry balances", must let arriving rows through: say so in the trigger's `when (...)`, because at commit the mark `app.sync_apply` is gone.
- **The position is saved together with the rows.** After a crash or a cut line the same page is sent again and changes nothing twice.
- **Writing the same again is no change.** The row keeps its version and does not travel, so a job that saves what it found never wins over a person.
- **The later change wins**, by `row_version`, then by server. Both sides decide alike. When both changed the same record without knowing of each other, the other version is kept and shown. Storing compares once more, for a record written here in that same instant (`overlap.test.ts`).
- **A row that cannot be stored yet waits** in `sync_waiting` and is tried again. It never holds up the rest.
- **Events do not travel.** A module that keeps worked-out figures listens to `sync.rows_arrived`.
- **Tills in the venue use the venue server. Everybody else uses the cloud**, which passes requests for that Branch on. While the venue is away, reads come from the cloud's copy with the header `x-mf-copy`, and changes are refused.
- **A restored cloud takes its records back** (`restore` in `docs/INSTALL.md`, `recovery.test.ts`). The cloud sets `recover_id` on each venue; the pull answer carries it (an optional field, so older venues are refused with "update" rather than misled); the venue sends all its branch's server holds to `/sync/node/recover`, then copies again. A venue that the backup does not know connects again with a new code and says which branch it holds.
- **A lost server** is replaced with "The computer is lost or broken". Invoices go on with a new prefix, because nobody knows which numbers the lost server still used. It may deliver sales from before for 30 days, but it gets no data and cannot change people or rights.

## Moving a venue that ran on its own

`cli.ts move-out` on its server, `move-in` on the cloud (`src/move.ts`, `application/move.ts`, `move.test.ts`; the steps are in `docs/INSTALL.md`). It is the first copy of a venue server, all branches and in the other direction: the same rows, stored by `applyChanges`, so totals and reports are worked out again on arrival. A table registered with sync `'none'` does not move: if a new one holds records rather than totals or sessions, it must be added to the file. The company's key travels inside the encrypted file and is sealed again with the cloud's secret.

## What a venue server may do

It holds the Company's shared records, so whoever controls that computer can change them, people and roles included. It cannot
reach other Companies. The cloud checks what is sent and what is already stored (`splitWrites` in `infrastructure/tables.ts`)
and sets aside, where the owner sees it:

- rows of another Branch;
- what only the cloud writes: payment gateway accounts and what a gateway said, and company-wide `'up'` tables such as pay
  and payroll (a supplier credit against its own bill and cash paid to suppliers are the exceptions);
- removing or creating a Branch or the Company, and removing a file.

A replaced server may only add rows and change its own Branch's. `hostile-server.test.ts` checks this. See `docs/SECURITY.md`.

## For other modules

- Recurring work: `each: 'company'` (default) runs in the cloud, `'branch'` on the server in charge of the Branch, `'server'` on both.
- A unique key on a shared table includes the Branch, or the id comes from `platform.stable_id`. Otherwise both sides can create the same thing and one of them waits forever.
- **`branch_id` decides where a row goes**, not `'up'` or `'both'` (`who-gets-what.test.ts`):

  | The row | Reaches a venue server |
  | --- | --- |
  | has the `branch_id` of that venue, in either kind of table | yes, both ways, also from before it was connected |
  | has the `branch_id` of another Branch, in either kind of table | never |
  | has no Branch, `'both'` | yes, every venue |
  | has no Branch, `'up'` | never |

  A table without `branch_id` follows the record it belongs to. `'up'` also stops a venue from writing rows of other Branches, so it is right for everything that belongs to one Branch.
- What a venue needs from all Branches, such as bill prices or a transfer between two Branches, has no column called `branch_id`. Name it `bill_branch_id`, `from_branch_id`.
- What must not lie on a computer in a venue, such as salaries, is `'up'` without `branch_id`.
- Figures over all Branches are worked out where `runsCompanyWork(ctx)` is true. A venue only has its own Branch's records, so it shows the last figures it received.
- A handler that changes records of every Branch asks `branchesRunHere(ctx)` first.

## Testing

`pages.test.ts` uses pages of three rows. `test/two-servers.ts` gives a cloud, a venue and a cable to pull out. `chaos.test.ts` does random work on both while the cable comes and goes. `MF_CHAOS_SEED=7 npx vitest run apps/api/src/modules/sync/chaos.test.ts` tries another order of events.

A test calls `servers.settled()` before it reads figures that earlier work changes: it waits for event work on both servers, for what the venue has to send, and for the venue to have what the cloud holds for it. `connect()` does the same after the first copy, which queues hundreds of events.

## Open

- One cloud process is assumed: a request is passed on by the process that holds the line. Several processes need the lines to be found across them.
- One Branch per venue server.
- No alert yet when a venue has been away for long.

## Who hears of rows that arrive

Handlers register with `onArrival(['schema.table', ...], name, run)` and are woken only for those tables. Before, every table that arrived woke every module: two days of one small venue made 6,700 jobs in the cloud, and each new module added more. `apps/api/test/arrivals.test.ts` fails on a table that does not exist or does not travel.
