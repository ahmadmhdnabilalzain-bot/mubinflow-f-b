# Report: stock and suppliers, the rest (`supply-rest`)

## 1. Branch and last commit

`claude/supply-rest`, code at `f105bfe1`, with `claude/stage-4` merged at `1bb8a1b2`. Only this report comes after it.

## 2. What a user can now do

Added since the lead's last joining:

- A swapped milk now takes the amount the dish uses of the one it replaces, in that size (audit 2, fault 5).
- A PDF bill is read from its own text on our server, English or Arabic, with no service; a photo or scan opens beside an empty form.
- Compare suppliers by the kilogram, litre or piece. A bill dearer than the last three is warned about while typed and after saving, with the dishes pushed over their cost target.
- Count on a phone in walking order, find a line by barcode (typed, hand scanner, or camera where the browser allows), and keep counting with no connection.
- See what to order tonight, with the figures behind each line, and make the order in one tap.
- Change a recipe from a later day, call the change off, and read old versions.
- The kitchen asks for things to be bought; a buyer orders them or says why not.
- Supplier bills to pay are grouped by how late they are, with a reminder when some are due.

Earlier on this branch, already joined: sending orders by email or WhatsApp with their state, bill capture, traceable deliveries without batch codes, transfer refusals with pictures, low-stock alerts, price approval above the order, two-server clashes and joining ingredients, equipment write-off, substitutes, standing orders, audit faults C1 to C5.

## 3. Proof

Run on `f105bfe1`, except where said.

```
$ pnpm lint                Checked 1817 files. No fixes applied.
$ pnpm typecheck           exit 0
$ pnpm db:types            no change
$ npx vitest run           three runs: 2218 passed, 2218 passed, and one run with 1 failed of 2218
$ pnpm build               exit 0
$ pnpm e2e --trace off     on this commit: still running, result to follow.
                           On a1438f6f (two small screen fixes earlier): 172 passed, 3 failed
```

- The 3 browser failures: two-step sign-in (also fails on untouched `stage-4`), and one each in ordering and shift planning, which pass on `stage-4` and passed twice alone here.
- **One intermittent test.** `stock/decisions.test.ts`, "asks the owner when a recipe and an ingredient were changed on both sides": failed once under the full run, passed in two more full runs and 8 times alone. I did not capture the assertion and do not know the cause.
- New screens were looked at with `pnpm shots` on the seeded demo, English and Arabic. That found two screens with the same Arabic name and fractions of bottles, both fixed.

### The supplier link's secret

`purchasing.order_send` keeps `link_hash` only (migration 1352 changed in place). The link was also readable in the stored email and in the inbox's WhatsApp message, so the email is now encrypted and emptied once sent, and the inbox shows the link masked with its secret encrypted. Inbox changes: `sendSupplierMessage` takes `secret?`, templates can carry `sealedSecret`, and a supplier order cannot be resent from the inbox (sending the order again makes a new link). The practice email sender writes what it was given to `<data dir>/practice-mail.log`, never on a live system.

Audit faults C1 to C5 (asked for by the lead) are fixed. With each fix switched off again, its test fails: `purchasing.test.ts` for C1, C4 and C5, the two "seen again" browser tests for C2 and C3.

Screens were looked at with `pnpm shots` on the seeded demo, English and Arabic, desktop and phone. That found the blank bill preview, since fixed.

## 4. Not done

Never tried for real: the Claude bill reader (needs a key), the email sender, the WhatsApp supplier template, the camera barcode scanner on a phone, push or mail of the alerts.

Limits of what was added:

- PDF reading handles compressed and packed files and Arabic; not locked files or unusual compression. It was tested on files made by Chromium and by hand, not on a real supplier's bill.
- Tonight's order knows nothing of holidays, Ramadan, weather or catering events.
- Counting works through a lost connection only if the sheet was already open.
- The dearer-bill warning costs dishes without their sizes and options.

Open in checklist 7.14 to 7.16:

| Item | What is missing |
| --- | --- |
| 7.14.10, 11, 13, 14 | Weighing open bottles, negative-stock policy, returnables, smallware and breakage |
| 7.15.6, 7.15.10, 12 | A test of a staff meal, substitute ingredients, recipe book with photos for cooks |
| 7.16.9, 10 | Preferred and backup supplier, rebates and consignment |
| 7.16.12 | Supplier e-invoices into stock and payables |
| D items | What-if simulator, supplier portal |

Other limits: email delivery reports are not read; a supplier who answers on WhatsApp lands in the inbox like a guest; after two ingredients are joined the keeper's weighted average ignores bills filed under the old one; joining cannot be undone.

## 5. Changes outside `stock` and `purchasing`

Since the lead's last joining (earlier ones are in the history of this file):

| Where | Change |
| --- | --- |
| `apps/web/src/app/routes.tsx` | Guest pages do not check the plan in the browser (it crashed the supplier's page); the lead made the same fix, merged |
| `ordering/index.ts`, `application/export.ts` | New export `coversByDay(ctx, since)` |
| `reservations/index.ts`, `application/floor.ts` | New export `guestsByDay(ctx, from, to)` |
| `ledger` | Daily job `ledger.bills_due`; age groups on pay-suppliers; texts |
| `packages/core` | `ageGroup(dueDate, today)` |
| `contracts/shared/notices.ts` | Kinds for the stock, buying and bills-due alerts |
| `docs/CHECKLIST.md` | Rows of 7.14 to 7.16 and the count tables |

New permission `purchasing.request` (manager, store keeper, kitchen). Migrations since the last joining: 1305, 1306, 1355. No new dependencies.

## 6. For the lead to decide

- Two migrations carry the number 1354 (`purchasing_reverse_charge` and `purchasing_standing`). They apply, since they are tracked by name.
- `e2e/identity.spec.ts` "requires two-step sign-in" fails on an untouched copy of `claude/stage-4` at `1bb8a1b2` as well as here.
- Which email provider to use, so that its exact format can be added.
