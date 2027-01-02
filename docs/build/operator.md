# Console of the operator, who sells the system (module `operator`, migrations 2500-2549)

Checklist 7.24 (reseller, status), 7.25 (trial, support, pause), request 23 in `docs/PLAN.md`. Cloud only.

- An own login area for the seller's staff, apart from the companies: own accounts, second factor required, own roles (sales, support,
  owner). No company user ever gets in, and the other way round. Prove it with tests for every endpoint.
- Customers: create one, see branches, plan, last activity, version and state of their venue servers, failed backups, open problems.
- Plans and prices per branch and month as in the plan, with add-ons (nightlife). Trials without a card, what happens when one ends,
  seasonal pause, late payment. A restaurant is never cut off in the middle of service: say what is limited and when, warn before.
- What a plan includes is checked in one place on the server (`features` of the company), and screens hide what is not included.
- Invoices for the subscription with VAT, using the tax module for the operator's own company. No card details are stored.
- Support access: the customer allows it for a limited time, sees who looked at what, can end it at once. Everything is in the log.
- A venue server keeps selling through a long time without internet: a signed licence file with a generous limit, warnings early.
- Export of everything a customer owns, and leaving: what is kept because the law wants it, what is erased.
- A status page and messages to all customers, such as planned work outside service hours.
