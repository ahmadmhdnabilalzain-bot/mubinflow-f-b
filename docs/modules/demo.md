# Demo venues

For showing the product: one made-up business of each kind, with weeks of trade.

| Command | Does |
| --- | --- |
| `pnpm seed <kind>` | Makes one: restaurant, cafeteria, cafe, fine_dining, bar, nightclub, hotel, bakery, cloud_kitchen. Sign in as `<kind>@example.com` (restaurant: `demo@example.com`), password `demo password` |
| `pnpm seed all` | All nine |
| `MF_DEMO=1 node apps/api/src/cli.ts demo-reset` | Throws the database away and makes all nine again |

- Companies made this way are marked (`identity.company.demo`), and every signed-in screen says they are a demo.
- `demo-reset` refuses unless `MF_DEMO=1` and every company in the database is a demo. Run it each night from cron on the
  demo installation. It needs `MF_ADMIN_DATABASE_URL`, and the service is better stopped while it runs.
- Names are first names or "Demo …"; phone numbers start 050000. Nothing is about a real person.
- A small venue takes about four minutes to make, so all nine take over half an hour.

## The tour

The demo banner leads to `/guide`: ten steps for an owner, manager, cashier, waiter, cook or accountant, each opening its
page beside a short explanation, and the guest's side as a numbered walk (booking, the queue, the beach, the nights ahead, the shop, a gift card). Ten minutes is the
aim; nobody was timed.

## Open

- The console's page (`/operator/demos`) makes venues only where `MF_DEMO=1`, in a process of its own, one at a time.
  It cannot remove or rebuild one: that is `demo-reset`.
- The demo restaurant uses practice senders and payment companies, which a server with `NODE_ENV=production` refuses:
  run a demo installation without it.
- The small venues do not fill every module (no payroll, catering, delivery riders, e-invoicing); the restaurant goes
  furthest.
- Guest-facing pages and printed papers of a demo do not say so.
