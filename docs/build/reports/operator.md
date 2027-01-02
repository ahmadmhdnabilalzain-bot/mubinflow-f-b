# Report: operator package

## 1. Branch

`claude/operator`, with `claude/stage-2` merged in (up to 01e52dd). The checks below ran on commit 6717a45; only this report was added after it.

## 2. What a user can now do

- **The seller** signs in at `/operator/login` with its own account and a required second step (owner, sales, support). It sees every customer with branches, venue servers, backups and what needs attention, adds customers, sets prices and plans, gives trials, announces a stop, writes invoices with VAT from its own books, marks them paid or takes them back by credit note, and writes messages to everybody.
- **A customer's owner** sees the plan, price, invoices and support contact under Settings, Subscription; changes the plan, pauses for the season, lets support look (read only, listed afterwards, ended at once), downloads everything and closes the account on a chosen day.
- **A venue's own server** keeps selling by a signed licence and reports its nightly backup.
- **Anybody** can see `/status`.

How an account is limited, and the decisions behind it: `docs/modules/operator.md`. The first seller account: `node apps/api/src/cli.ts operator-owner <email> <name>`.

## 3. Proof

```
$ pnpm lint
Checked 1060 files in 1074ms. No fixes applied.

$ pnpm typecheck   (exit 0)
> tsc -p packages/core && tsc -p packages/contracts && tsc -p packages/uae-rules && tsc -p apps/api && tsc -p apps/web && tsc -p .

$ pnpm db:types    (no diff)

$ npx vitest run
 Test Files  94 passed (94)
      Tests  861 passed (861)

$ pnpm build
✓ built in 1.03s

$ pnpm e2e --trace off
  83 passed (5.5m)

$ bash deploy/test.sh mubinflow-operator
  ok: a version that cannot start leaves the old one running
  ok: updated, and the data is still there
All good
```

## 4. Not done

| Item | Why |
| --- | --- |
| White-label and reseller tiers (7.24) | The console is for one seller. Resellers with their own customers and brand would be a second layer of accounts |
| Uptime target and history on the status page (7.24) | It shows the state now and the messages. History needs monitoring outside the product |
| Update windows outside service hours (7.24) | Belongs to updating, not to the console |
| Published response times, WhatsApp support button (7.25) | Phone, email and hours are shown. Response times are a promise the business has to make first |
| Paying the subscription online, reminders by email or WhatsApp | Payment is recorded by hand; warnings show in the product. No card details anywhere |
| Deleting what was kept after the legal years | Needs the lawyer's list of what and when |
| Erasing all personal data on leaving | Guests and logins are erased. Staff files, supplier contacts, messages from unknown numbers and connection secrets stay in the database |
| Export of a very large group | Built in memory, no ZIP64 |
| Limiting a server that never connects and has no licence loaded | Without a licence it is not limited |
| Hiding the till's guest search on a plan without guests | It answers "not in your plan" instead |

`deploy/test.sh` passed with the changed `nightly.sh` and `compose.yaml`. No outside company is involved, so there is no real connection left to try. Not tried: a real cloud with https, a real venue computer.

## 5. Changes outside my module

**Platform** (all additive; without a seller account nothing changes):
- `services.entitlement({ endpoint, companyId, closingHour, branchId })`: asked for every request of a company and public pages of a branch; set by operator.
- `services.supportLog({ companyId, actor, path })`, `isSupport(actor)`, `HIDDEN_FROM_SUPPORT`, `CLOSED_TO_SUPPORT`: support sessions are read only in `http.ts` and `routes.ts`, and are loaded in `session.ts`.
- Config `MF_LICENCE_PUBLIC_KEY`; CLI command `operator-owner`.
- `identity.operator_user` moved to `operator.staff` (new migration).

**Other modules**, through their `index.ts`:
- identity: `closeCompany(ctx)`, `ownerOf(ctx): Promise<{ name, email } | null>`, `setOwnerSignIn(ctx, { email, password })`; now also exports `updateBranch`, `updateCompany`, `refuseIfGuessing`, `noteFailure`, `clearFailures`. `getMe` answers for a support session.
- tax: `lastSales(ctx): Promise<{ branchId, at }[]>`.
- ledger: `receiveFromCustomer(ctx, { sourceKey, date, amountFils, into: 'bank' | 'cash' | 'credit_note', party, branchId })`.
- guests: `eraseAllGuests(ctx): Promise<number>`.
- ordering: seating a booking asks `services.entitlement` before it opens an order.

**Screens shared by all:** the side menu and routes hide what the plan does not include; console and till layouts show the account banner; the incoming-call pop-up follows the plan.

**Contracts** exported by operator: `PLAN_FEATURES`, `featureOfApi`, `featureOfPage`, the operator endpoints. Common texts: `errors.not_in_plan`, `account_limited`, `selling_stopped`, `support_read_only`.

**Deploy:** `nightly.sh` reports each backup; `compose.yaml` passes `MF_LICENCE_PUBLIC_KEY`.

**Demo:** `pnpm seed` adds a seller (`seller@example.com`, `demo seller password`, sets up the second step at first sign-in), two other customers and a message.

Migrations 2500 to 2505.

## 6. For the lead to decide

1. **Prices:** Start 199, Restaurant 449, Complete 899, Nightlife 499, Delivery 149 a month per branch; a year costs ten months. Editable in the console.
2. **The ladder:** trial 30 days, 7 days' grace, 30 days limited, then no new orders. Late payment: limited after 14 days, never stopped by itself.
3. **Pause:** 25% of the price, at most 120 days a year, given back on the next invoice for days really paused.
4. **What each plan includes:** `contracts/src/operator/features.ts`.
5. **Licence:** set `MF_LICENCE_PUBLIC_KEY` in the product given to venues (the console shows the key). Without it a server trusts the first key the cloud sends. Should the installer require a licence for a server with no cloud?
6. **New modules** (delivery, nightlife, insights, devices) must keep their API paths under the prefixes in `features.ts` to be covered by the plan check, and new pages that open an order must be added to `OPENS_ORDER` in `operator/domain/account.ts`.
7. **Legal:** the closing and retention wording needs the lawyer; the 7 years come from `RECORD_RETENTION`.
