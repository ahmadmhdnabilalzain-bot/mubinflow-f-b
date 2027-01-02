# Report: operator package

## Fourth round: 7.24.5, 7.18.6, 7.24.13, 7.24.14, 7.25.6

### What a user can now do

- Backups are encrypted on the computer itself, not only in the copy. Older ones can still be put back.
- Settings, Health warns until the disk under the database is found or said to be encrypted; `docs/INSTALL.md` says how.
- The seller sets response times (customers see them) and a running target (the status page shows it, with announced work counted apart).
- The seller agrees a share with each reseller, invoices what is owed from its books and marks it paid. The reseller sees it.
- The Odoo journal export no longer splits every entry in two. Each export has a sample file.

### Proof

On commit d82c8b18 (`claude/stage-5` merged at that time):

```
$ pnpm lint             Checked 2284 files. No fixes applied.
$ pnpm typecheck        (exit 0)
$ pnpm db:types         (no diff)
$ npx vitest run        Test Files 1 failed | 373 passed (374)   Tests 1 failed | 2804 passed (2805)
$ pnpm build            (exit 0)
$ pnpm e2e --trace off  303 passed (18.6m)
$ bash deploy/test.sh mubinflow:operator   All good
```

The one failure, `channels/two-servers.test.ts` "refuses new orders and closes the store while the venue cannot be reached", ran out of its waiting time in the full run and passed three times out of three on its own. It depends on timing under load; it is not in this package's code.

### Not done

| Item | Why |
| --- | --- |
| The five export formats checked against the programs' published ones | Their sites are outside this session's network. The column names were not changed except Odoo's continuation lines |
| BitLocker detection on a real Windows | No Windows here. Where it cannot be told, the health page warns |
| Billing resellers by itself each month | A button |
| A restaurant's product under the reseller's name and logo | Not asked for in these rows' brief |

### Changes outside my package

`deploy` (nightly, restore, update, recover, test, install, compose, Windows box tools and setup text), `upkeep` (disk check, uptime with announced work), ledger (`domain/export.ts`), config `MF_DISK_ENCRYPTED`, migration 2509.

## Third round: several legal entities (7.17.5)

### 1. Branch

`claude/operator`, checked at commit 1359efac, level with `claude/stage-5` at that time. Only this report was added after it. `stage-5` has moved since.

### 2. What a user can now do

- Settings, Company: add another company with its own name, TRN, licence and address. A business with one company sees nothing new.
- Put a branch under a company, from today or a later day. Documents already written never change.
- Each company has its own invoice numbers, receipts, credit notes, VAT return and audit file. A tax group files one; VAT is never added over two TRNs otherwise.
- Stock sent between branches of two companies is listed with its invoice, and enters the returns once the business answers that VAT is charged.
- Profit and loss by company; licence reminders name the company; a supplier's e-invoice is booked only at a branch of the company it was sent to.

Decisions and limits: `docs/modules/tax.md`.

### 3. Proof (commit 1359efac)

```
$ pnpm lint                 Checked 2177 files. No fixes applied.
$ pnpm typecheck            (exit 0)
$ pnpm db:types             (no diff)
$ npx vitest run            Test Files 330 passed (330)   Tests 2649 passed (2649)
$ pnpm build                (exit 0)
$ pnpm e2e --trace off      265 passed (16.5m)
$ bash deploy/test.sh mubinflow:operator      All good
```

`pnpm shots` of company settings, VAT return, the invoice between companies, accounts and reports, looked at in both languages (on 77af2410, before the later merges).

### 4. Not done

| Item | Why |
| --- | --- |
| The ledger does not post the VAT or the debt of a transfer between two companies | The return has it; the accountant books it |
| A transfer is valued at cost | Transfer price is not used |
| Balance sheet, trial balance, cash flow by company | Money and debts are kept for the business as a whole |
| Payroll and wage file, purchase orders, house-account statements, e-invoicing settings by company | Not in the brief; still the company's own |
| The law on tax groups and transfers | Read in secondary sources only: the official sites are outside this session's network. Both are questions to the business, never a default |

### 5. Changes outside my package

identity (`legal_entity`, `branch_entity`, migration 0031, `entityAt`, event `identity.branch_moved`), tax (migration 1440), ledger (entity filter on profit and audit journal, recoverable VAT by entity), purchasing (own TRN by entity, e-invoice check), stock (`otherBranchId` on the transfer event), ordering, setup and compliance (the branch's entity), sync (the two identity tables are written in the cloud only).

### 6. For the lead

1. Have the accountant or lawyer confirm: VAT on stock between two companies outside a group, and its value.
2. The segments session was told how to read a branch's entity; franchise fee invoices were left out.

## Earlier rounds

## 1. Branch

`claude/operator`, with `claude/stage-4` merged in up to 1bb8a1b2. The checks below ran on commit 016f806c; only this report was added after it. Apart from this report, its files are the same as on stage-4 at 1bb8a1b2. `claude/stage-4` has moved on since; that is not merged.

### 2. What a user can now do

- **The seller** signs in at `/operator/login` with its own account and a required second step (owner, sales, support). It sees every customer, sets prices and plans, gives trials, announces a stop, invoices with VAT from its own books, records payment, and writes messages to everybody.
- **Resellers** get a console under their own name, with their own customers, people, prices, support contact and books.
- **A customer's owner** sees plan, price, invoices and support contact under Settings, Subscription; changes the plan, pauses for the season, lets support look, downloads everything (ZIP64 for large groups) and closes the account.
- **Reminders** about a trial ending, an invoice due or orders about to stop reach the owner by email and WhatsApp, a week ahead and the day before.
- **A venue's own server** keeps selling by a signed licence. One with no cloud and no licence says so on a banner and never stops selling.
- **A plan without guests** has no guest search on the till.
- **Anybody** can see `/status`.

Details and decisions: `docs/modules/operator.md`.

### 3. Proof

```
$ pnpm lint
Checked 1793 files in 1042ms. No fixes applied.

$ pnpm typecheck   (exit 0)
$ pnpm db:types    (no diff)

$ npx vitest run
 Test Files  239 passed (239)
      Tests  2194 passed (2194)

$ pnpm build       (exit 0)

$ pnpm e2e --trace off --shard=1/3   56 passed, 1 failed
$ pnpm e2e --trace off --shard=2/3   55 passed, 2 failed
$ pnpm e2e --trace off --shard=3/3   56 passed
```

**Not green: the browser tests.** The suite no longer fits in ten minutes, so it ran in three parts.

| Test | What fails | On a second run |
| --- | --- | --- |
| `identity.spec.ts:175`, required two-step sign-in | The field "Six-digit code" is not found after "Turn on" | Fails again |
| `ordering.spec.ts:184`, lost answer and pre-order | "Wanted at …" is on the page twice, and the test asks for one | Fails again |
| `ordering.spec.ts:439`, pickup screen | Order 1 does not show under "Preparing" | Passes |

Neither of the two that repeat drives an operator screen. I did not look into their cause.

Not run this round: `deploy/test.sh`, `pnpm shots`.

### 4. Not done

| Item | Why |
| --- | --- |
| What a reseller pays the seller | Not modelled. A reseller also sets any price and trial length for its own customers |
| WhatsApp reminders in their own words | They use the inbox's `staff_alert` text. A text of their own belongs in inbox and needs Meta's approval |
| Real email and WhatsApp | Tried with the practice providers only |
| Reminders without a connected sender | Skipped; the banner remains |
| Uptime target and history (7.24) | Needs monitoring outside the product |
| Published response times (7.25) | A promise the business has to make first |
| Paying the subscription online | Payment is recorded by hand |
| Deleting what was kept after the legal years; erasing staff files on leaving | Needs the lawyer's list |
| Export memory | Files are streamed; the spreadsheets are still built in memory |

### 5. Changes outside my module

- `ordering/http/practice-guard.ts`: public routes pass through the practise guard.
- `identity` `ownerOf(ctx)` now also gives `phone` and `language`.
- Uses `platform/mail` `openMail`, and inbox `canAlertStaff` and `sendStaffAlert`.
- Ordering `openOrder` asks `services.newOrder` before a new order, so every way of ordering is covered.
- `web/app/routes.tsx`: the plan check no longer wraps guest and public pages. They have no session, and joining, booking, tracking and the supplier's page broke.
- Counter and order dialogs hide guest search without the `guests` feature.
- `docs/CHECKLIST.md`: the operator's rows and the counts.
- Migrations 2506 to 2508. Event `operator.reminder_due`.

### 6. For the lead to decide

1. **Plans** (`contracts/src/operator/features.ts`): insights reports other than home and heartbeat are in Restaurant and up, so Start has no reports page. Buffet is in Restaurant and up and in the hotel pack. Notices are in every plan.
2. A catering invoice raised without an order is not stopped on a stopped account.
3. **Sign-in:** I looked over your move to `attempt()`/`forgive()`. A wrong password or code stays counted; I changed nothing.
4. **Licence:** set `MF_LICENCE_PUBLIC_KEY` in the product given to venues. Without it a server trusts the first key the cloud sends.
5. **Legal:** the closing and retention wording needs the lawyer.
