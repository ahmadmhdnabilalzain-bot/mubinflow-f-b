# MubinFlow F&B

One system that runs a UAE restaurant, café, bar, nightclub or any other food and beverage business: till, kitchen, table QR ordering and payment, bookings, guests, stock, suppliers, costing, accounting, staff and compliance. In the cloud or on a small server in the venue.

- [The plan](docs/PLAN.md)
- [How it is built](docs/ARCHITECTURE.md)
- [Words we use](GLOSSARY.md)
- [Rules for working in this repository](CLAUDE.md)

## Run it

Needs Node 22.18 or later, pnpm and PostgreSQL 16.

```bash
pnpm install
pnpm db:start
pnpm db:reset
pnpm dev
```

Open http://localhost:5173 and create a company.
