# Report: operator package

## 1. Branch

`claude/operator`, with `claude/stage-4` merged in (up to f1cf67a1). The checks below ran on commit a08ffd08; only this report was added after it.

**Take the start-up fix first: `claude/stage-4` at f1cf67a1 does not start.** `lookOnlyWhilePractising` drops `implement.public`, which the segments routes use. It is fixed on this branch.

## 2. What a user can now do

- **The seller** signs in at `/operator/login` with its own account and a required second step (owner, sales, support). It sees every customer, sets prices and plans, gives trials, announces a stop, invoices with VAT from its own books, records payment, and writes messages to everybody.
- **Resellers** get a console under their own name, with their own customers, people, prices, support contact and books.
- **A customer's owner** sees plan, price, invoices and support contact under Settings, Subscription; changes the plan, pauses for the season, lets support look, downloads everything (ZIP64 for large groups) and closes the account.
- **Reminders** about a trial ending, an invoice due or orders about to stop reach the owner by email and WhatsApp, a week ahead and the day before.
- **A venue's own server** keeps selling by a signed licence. One with no cloud and no licence says so on a banner and never stops selling.
- **A plan without guests** has no guest search on the till.
- **Anybody** can see `/status`.

Details and decisions: `docs/modules/operator.md`.

## 3. Proof

```
$ pnpm lint
Checked 1656 files in 1027ms. No fixes applied.

$ pnpm typecheck   (exit 0)
$ pnpm db:types    (no diff)

$ npx vitest run
 Test Files  3 failed | 195 passed (198)
      Tests  3 failed | 1949 passed (1952)

$ pnpm build
✓ built in 1.00s

$ pnpm e2e --trace off
  157 passed (9.2m)
```

**Not green: 3 unit tests.** All three fail the same way on `claude/stage-4` f1cf67a1 with only the start-up fix added:

| Test | What fails |
| --- | --- |
| `test/security/every-endpoint.test.ts`, secrets | `segments.quote_send.link_key` is stored readable and is not on the list. Hash or seal it, or add it with its reason |
| `demo/demo.test.ts`, "leaves no job or event undone" | 6 events still pending; those looked at were `notices.plan`, due a minute after the demo's clock |
| `test/practice-evening.test.ts` | Stops at `id_check: Check the ID first` |

`sync/recovery.test.ts` also failed now and then on stage-4 at cf3a7218. It passed in the final run.

Not run this round: `deploy/test.sh`, `pnpm shots`.

## 4. Not done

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

## 5. Changes outside my module

- `ordering/http/practice-guard.ts`: public routes pass through the practise guard.
- `identity` `ownerOf(ctx)` now also gives `phone` and `language`.
- Uses `platform/mail` `openMail`, and inbox `canAlertStaff` and `sendStaffAlert`.
- Ordering `openOrder` asks `services.newOrder` before a new order, so every way of ordering is covered.
- `web/app/routes.tsx`: the plan check no longer wraps guest and public pages. They have no session, and joining, booking, tracking and the supplier's page broke.
- Counter and order dialogs hide guest search without the `guests` feature.
- `docs/CHECKLIST.md`: the operator's rows and the counts.
- Migrations 2506 to 2508. Event `operator.reminder_due`.

## 6. For the lead to decide

1. **Plans** (`contracts/src/operator/features.ts`): insights reports other than home and heartbeat are in Restaurant and up, so Start has no reports page. Buffet is in Restaurant and up and in the hotel pack. Notices are in every plan.
2. A catering invoice raised without an order is not stopped on a stopped account.
3. **Sign-in:** I looked over your move to `attempt()`/`forgive()`. A wrong password or code stays counted; I changed nothing.
4. **Licence:** set `MF_LICENCE_PUBLIC_KEY` in the product given to venues. Without it a server trusts the first key the cloud sends.
5. **Legal:** the closing and retention wording needs the lawyer.
