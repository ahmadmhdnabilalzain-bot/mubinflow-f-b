# Report: stock and suppliers, the rest (`supply-rest`)

## 1. Branch and last commit

`claude/supply-rest`, code at `1635eb08`: this branch with `claude/stage-5` merged at `0086b2c1`. Only this report comes after it. `stage-5` has since moved to `41148003`; a trial merge has no clashes, but the two together were not tested.

## 2. What a user can now do

The lead's four items and the allergy fix:

- A supplier's e-invoice and a photographed bill end in the same draft and are checked on the same screen.
- Take free goods on a delivery, record goods on consignment and bill only what was used, and agree a rebate and see what is still owed (`/purchasing/consignment`, `/purchasing/rebates`).
- Write down what may replace an ingredient and use it when something runs out (`/stock/substitutes`). Stock, cost and allergens follow it; kitchen, till and guest pages warn.
- A supplier without an account opens a page by their own link: confirm or change an order, send a delivery note or bill, propose new prices. Nothing but a confirmation counts until someone accepts it (`/purchasing/from-suppliers`). The link can be withdrawn.
- Audit 3, number 7: allergen names show correctly in the ingredient form and recipes, with a test over every allergen and language.
- Help boxes on stock and purchasing pages showed raw keys. The texts are written and the help test now covers those pages.

Earlier work on this branch was joined before.

## 3. Proof

Run on `1635eb08`, all green:

```
$ pnpm lint                          Checked 2187 files. No fixes applied.
$ pnpm typecheck                     exit 0
$ pnpm db:reset && pnpm db:types     no change
$ npx vitest run                     333 files passed; 2657 tests passed
$ pnpm build                         exit 0
$ pnpm e2e --trace off               271 passed
$ bash deploy/test.sh mubinflow:supply    23 ok, "All good"
```

- The image was built here with `--network host` and `--secret id=ca` because of this machine's proxy. The Dockerfile is unchanged.
- Looked at: new console screens with `pnpm shots` on the seeded demo, the supplier's page on a phone in English and Arabic.

## 4. Not done

Never tried for real: the Claude bill reader (needs a key), the email sender, the WhatsApp supplier template, the camera barcode scanner on a phone, a supplier opening their link over the public internet.

Limits:

- The supplier page and rebates are cloud only. No price benchmark between customers: it would share their data.
- A supplier's photo of a bill becomes a draft only where a bill reader is set up; otherwise the person opens the file and types it.
- Rebates received are not booked in the ledger, and used but unbilled consignment is not accrued. Both are for accounts-rest.
- A substitute's allergens are added to order lines not yet made; tickets already printed are not reprinted.

Open in checklist 7.14 to 7.16: see the rows marked `partly` in `docs/CHECKLIST.md`.

## 5. Changes outside `stock` and `purchasing`

| Where | Change |
| --- | --- |
| `catalog` | Migration 1102 and `setStockAllergens`: allergens a substitute adds to a dish |
| `ordering` | Substitute allergens on unmade order lines; two missing error texts |
| `web` till, kitchen, guest item sheets, `entities/order` | Substitute warnings |
| `contracts/operator/features.ts` | `supplier` page belongs to the stock feature |
| `contracts/shared/notices.ts` | `purchasing.supplier_sent` |
| `apps/api/test/security/every-endpoint.test.ts` | The supplier's file upload listed with its guard |
| `features/help/texts.test.ts`, help texts | Stock and purchasing pages covered |
| `apps/api/src/demo/storeroom.ts` | A rebate, a substitute, a supplier's price proposal |
| `docs/CHECKLIST.md` | Rows 7.15.10, 7.16.10, 7.16.13 and counts |

Migrations: 1102, 1307, 1308, 1356, 1357, 1358. No new dependencies.

## 6. For the lead

- The newer `stage-5` widens the help test to every folder depth and changes the same texts. It merges without clashes, but run that test after joining.
- Accounts-rest: `purchasing.rebate_received` is emitted and waits for a ledger handler.
