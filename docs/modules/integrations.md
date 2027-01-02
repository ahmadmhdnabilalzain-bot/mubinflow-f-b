# Integrations

Other software works with one Branch through a key, and is told what happens there by webhooks. Settings, Integrations.

## The public API, version 1

Under `/api/v1`. Its shapes are written out in `packages/contracts/src/integrations/v1.ts`, apart from the screens'
contracts, and the description at `/api/v1/openapi.json` is made from them. Within version 1 fields are only added.

| Call | Right of the key |
| --- | --- |
| `GET /v1` | none, any key |
| `GET /v1/menu`, `PUT /v1/menu/items/:id/availability` | `menu.read`, `menu.write` |
| `GET /v1/orders`, `GET /v1/orders/:id`, `POST /v1/orders` | `orders.read`, `orders.write` |
| `GET /v1/invoices`, `GET /v1/payments` | `invoices.read`, `payments.read` |
| `GET /v1/stock` (no costs) | `stock.read` |
| `GET /v1/guests?search=` (a phone or regular number) | `guests.read` |

## A restaurant's own AI assistant

`POST /api/mcp` speaks the Model Context Protocol (streamable HTTP, answers as plain JSON). Its tools are the calls in
the table above and nothing else, with the key as the bearer token.

- A key does what it was given, and never more than the person who made it may do today. Somebody who left, or lost a
  right, takes the assistant's right with them.
- Reading only unless the key was given a right that changes: such tools are not even listed otherwise.
- Every message is in the activity log, refused ones too. A web page from another address is turned away.
- Keys made before migration 2701 do not know who made them and get no tools here but `key`. Make a new one.

## Decisions

- A key is for one Branch, is shown once and kept as a fingerprint, and may have an end date. 120 requests a minute.
  Every call is in the activity log, refused ones too.
- An order put in by software is priced from the menu and waits on the till: the staff send it. The caller's own
  `reference` makes sending it twice harmless.
- A key reading guests takes the right to export guests to make. A guest is found by a number only, never by name.
- A **sandbox** key sees the menu and the practice orders. Its own orders are checked and kept aside, never on a till.
  Invoices, payments, stock and guests are made-up samples.
- Keys exist in the cloud only. A Branch with its own server takes no writes through the API, because the cloud holds a
  copy of it.
- Webhooks are set in the cloud and sent by the server where the thing happened, so a venue sends its own news. They
  carry numbers and ids, never a guest's name or phone.
- A message is signed: `mubinflow-signature: t=<seconds>,v1=<hex>`, HMAC-SHA256 of `<t>.<body>` with the secret shown
  when the address was added. Only https on the public internet, no redirects.
- A message not answered with 2xx is tried again after 1, 5, 30, 120, 720 and 1440 minutes, then marked failed.
  "Send again" starts over. A receiver can get a message twice and tells by its `id`.

## Open

- No receiver outside this machine was ever called: the sending is tried with a stand-in.
- Which plan includes integrations is not decided: every plan has it for now.
- The demo restaurant has no key or webhook.
- Old messages and sandbox orders are never cleared away.
- No real assistant was connected from here: the protocol is tried by tests. There is no sign-in without a key (OAuth).
