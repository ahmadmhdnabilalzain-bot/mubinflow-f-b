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
page beside a short explanation, and links to what a guest sees (booking a table, buying a gift card). Ten minutes is the
aim; nobody was timed.

## Open

- No button in the operator's console: making a demo moves a clock through past weeks and runs the timed jobs, which
  must not happen in a database that serves real companies.
- The small venues do not fill every module (no payroll, catering, delivery riders, e-invoicing); the restaurant goes
  furthest.
- Guest-facing pages and printed papers of a demo do not say so.
