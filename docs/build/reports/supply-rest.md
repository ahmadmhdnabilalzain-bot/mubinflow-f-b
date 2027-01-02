# Report: stock and suppliers, the rest (`supply-rest`)

## 1. Branch and last commit

`claude/supply-rest`, code at `e40fc6b`, based on `claude/stage-4` (`cfd884f`). Only this report comes after it.

## 2. What a user can now do

- Send a purchase order by email or WhatsApp with one tap and see what happened to it: sent, delivered, read, opened, confirmed. The supplier confirms from a link. Without any connection, "Open in WhatsApp" opens a ready message on the person's own phone.
- Photograph a supplier bill or pick a PDF, check what was read beside the paper, and save it. Lines are joined to ingredients and deliveries, corrections are remembered per supplier, totals that do not add up are shown and left to the person.
- Receive perishable food with no batch code or date and still be able to recall it. Expired goods need a written reason.
- Refuse all or part of a transfer with a reason and pictures; the sending branch is told and sees them.
- Hear at once when an ingredient falls under its level (one message when a sale takes several under), and get one list per branch at 09:00 of everything still to order.
- Have a manager's PIN asked for a bill more than a chosen percentage above the ordered price. Off until the company sets it.
- Decide, on one screen, between two versions of a recipe or ingredient changed on both servers, and join two ingredients that are one.
- Buy equipment on a supplier bill and have it written off month by month; a credit reduces what is left.
- Receive something else in place of an ordered item against that line.
- Have an order repeat on chosen weekdays; it is made at 06:00 and a person sends it.
- Move stock between store rooms, close an order that arrived short, open waste and delivery photos, see what a bill asks above the order price. The suggested supplier is now the cheapest, and the order page says why.
- The weighted average no longer depends on whether the bill or the delivery reaches the cloud first. Rule and examples: `stock/average.test.ts`.

## 3. Proof

Run on `e40fc6b`, after merging `claude/stage-4`. **Not all green: every failure below also happens on an untouched copy of `cfd884f`.**

```
$ pnpm lint
Checked 1588 files in 972ms. No fixes applied.

$ pnpm typecheck        exit 0
$ pnpm db:types         no change

$ npx vitest run
 Test Files  3 failed | 176 passed (179)
      Tests  4 failed | 1837 passed | 8 skipped (1849)

$ pnpm build
✓ built in 784ms

$ pnpm e2e --trace off
  47 failed, 98 passed
$ pnpm e2e --trace off --shard=1/2
  1 failed, 72 passed
$ pnpm e2e --trace off --shard=2/2
  72 passed
```

Failing on `claude/stage-4`, none in `stock` or `purchasing`:

| What | Where it comes from |
| --- | --- |
| Whole browser run: 45 of the 47 are `429` on sign-up. The limit is 100 an hour from one address (`identity.signUp`) and the joined suite signs up more often. Each half passes by itself, but for the next row | shared test setup |
| `e2e/operator.spec.ts` "takes a plan": the Guests menu is still shown | operator |
| `segments/groups.test.ts` "keeps the menu out of the hands of the franchisee": `forbidden` instead of `menu_locked` | segments |
| `demo.test.ts`: `leave_overlaps` in `demo/team.ts` `planRota` | team demo |
| `security/every-endpoint.test.ts`, 3 tests: five routes not listed (library, channels, operator, sync recover); `identity.operator_user` listed but gone; `channels.delivery.tracking_token` and `operator.staff.totp_secret` not listed | channels, operator and others |

### The supplier link's secret

`purchasing.order_send` keeps `link_hash` only (migration 1352 changed in place). The link was also readable in the stored email and in the inbox's WhatsApp message, so the email is now encrypted and emptied once sent, and the inbox shows the link masked with its secret encrypted. Inbox changes: `sendSupplierMessage` takes `secret?`, templates can carry `sealedSecret`, and a supplier order cannot be resent from the inbox (sending the order again makes a new link). The practice email sender writes what it was given to `<data dir>/practice-mail.log`, never on a live system.

Audit faults C1 to C5 (asked for by the lead) are fixed. With each fix switched off again, its test fails: `purchasing.test.ts` for C1, C4 and C5, the two "seen again" browser tests for C2 and C3.

Screens were looked at with `pnpm shots` on the seeded demo, English and Arabic, desktop and phone. That found the blank bill preview, since fixed.

## 4. Not done

Never tried against the real service:

- The Claude API bill reader. It is tested against a stand-in that answers in the API's shape. It needs a key, and `claude-opus-5-6` needs 30-day data retention on that organisation.
- The email sender. It posts a generic `{from, fromName, to, subject, text}`; a named provider may need a few lines in `infrastructure/email.ts`.
- The WhatsApp template for suppliers, which Meta has to approve first.

Open in checklist 7.14 to 7.16:

| Item | What is missing | Why |
| --- | --- | --- |
| 7.14.3 (M) | Low-stock alert by push, email or WhatsApp: it is in the app only | No push service; not in the brief |
| 7.15.5 (M) | Recipe changes dated ahead, and a screen of old versions | Not in the brief; needs costing by date |
| 7.16.3 (M) | A separate purchase request. Only bill lines tied to a delivery of an order are compared with its price, so a bill entered without ticking the delivery is not checked | Not built |
| 7.16.5 (M) | Ageing buckets and due reminders | Belongs to `ledger` |
| 7.14.10, 11, 13, 14 | Weighing open bottles, negative-stock policy, returnables, smallware and breakage | Not built |
| 7.15.10, 12 | Substitute ingredients, recipe book with photos for cooks | Not built |
| 7.16.9, 10 | Comparing quotes and preferred supplier, rebates and consignment | Not built |
| 7.16.12 | Supplier e-invoices into stock and payables | Not built; the bill draft would be the place to put them |
| D items | Forecast, what-if simulator, supplier portal | Not built |

Other limits:

- Email delivery reports are not read. Arrival is known when the supplier opens or confirms the link.
- A supplier who answers on WhatsApp lands in the inbox like a guest. If chat booking is on, it may try to help them.
- After two ingredients are joined, the weighted average of the keeper does not take in bills still filed under the old one.
- Joining cannot be undone.
- `demo.test.ts` took 62 s run alone on this machine, above the "under a minute" of the build notes. The buying story added here is a few requests; I did not time it without them.

## 5. Changes outside `stock` and `purchasing`

| Where | Change |
| --- | --- |
| `inbox/application/outbox.ts`, `index.ts` | New exports: `canMessageSupplier(ctx): Promise<boolean>`, `sendSupplierMessage(ctx, { phone, name, text, dedupeKey, template? }): Promise<string \| null>`, `messageStates(ctx, ids): Promise<Map<id, { status, problem }>>`. Text `kind.supplier_order` |
| `ledger/application/assets.ts`, `index.ts` | Handlers `ledger.assets` and `ledger.asset_credit`. No ledger migration |
| `contracts` events | `purchasing.bill_posted` lines: optional `writeOffMonths`. `supplier_credit_posted` lines: optional `billLine`. New `stock.ingredients_joined { fromId, toId }` |
| `packages/core` | `totalsGap(lines, printed)` and type `PrintedTotals` |
| `apps/api/src/app.ts` | Content security policy: `frame-src 'self' blob:`, so a PDF bill can be shown beside its form |
| `apps/api/src/demo` | `supply.ts`: one confirmed order and one bill waiting to be checked |
| `apps/api/test/recall.test.ts` | The instant alert is asserted as before, and the morning list beside it |
| `docs/CHECKLIST.md` | Rows 7.14.3, 4, 6, 12 and 7.16.3, 4, 6, 7, 8 (4 and 6 again after they were built), request rows 12 and 16, contradiction 8, and the count tables, recomputed from the rows |

New exports of my modules: `deliverOrderEmails(services)`, `readWaitingBills(services)` from `purchasing/index.ts`.

Migrations: 1302, 1303, 1304, 1351, 1352, 1353, 1354.

No new dependencies. The Claude reader therefore calls the API over plain HTTPS and not through the SDK.

## 6. For the lead to decide

- Which email provider to use, so that its exact format can be added.
- `docs/build/reports/audit.md` is the audit's own report and was not edited; its C1 to C5 are fixed.
- The activity log had no entry text for the low-stock alert before, so there was none to restore.
