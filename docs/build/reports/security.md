# Security review: report

## 1. Branch and last commit

`claude/security`, with `claude/stage-5` joined up to b14c737b. The code was last changed in fe72f3f7; the commit after it
changes only documents.

## 2. What a user gets

The threats, what stops them, 78 items found and fixed, and what is still open: [docs/SECURITY.md](../../SECURITY.md).
The worst ones fixed:

- A cashier could read the code of any gift card through the renewal of a subscription (new in stage 5, not released).
- A manager could give themselves more rights, or take over a colleague's account.
- Enough sign-in attempts at once hung the whole server.
- Rights in one Branch changed money and menus of the whole Company.
- A tampered venue server could run a script on the cloud's site, and change pay, bank and payment records.
- The booking page and the online shop could be used to flood a phone or the kitchen.

After the lead's review:

- The online shop holds back only orders nobody vouches for. A busy evening of known guests is never held or refused. The
  number of unproven orders an hour before staff must accept them is a setting of the shop.
- The join page counts consent to offers only after a code sent to the number.
- Work photos are private; feedback, correction requests, the list of accounts and tips respect the Branch.
- Pages about what all Branches share are hidden from, or explained to, somebody with rights in one Branch.
- Incident illness details and phone numbers are encrypted.
- A company can require two-step sign-in of everybody with office rights. Off by default, with a reminder.

After joining stage 3 and stage 4 (rows 25 to 33 of the table):

- The parts written before the guards existed (night life, insights, devices and the bridge, setup, segments, people,
  supply) were read again; what was found is fixed, test first.
- `recover()` was attacked like the other sync calls; the public pages for tracking, supplier orders and quotations and the
  seller's support sessions were checked.
- `nightlife.comp.token_code`: I agree it may stay readable. It is printed on a paper token, is good for one night and is
  taken once, by staff who may give comps.

What people will notice: a manager of one Branch can no longer bring in files other than staff, change alerts or
scheduled reports, or set how orders are sent (now the owner). Importing needs a password, not a PIN. Night staff without
guest rights see the last four digits of a phone number.

## 3. Proof

**The release gate** (71d51106, on `claude/round-5`): lint and types clean, `vitest` 3478 of 3478, `pnpm e2e` 353 of
355. The two were journeys that still typed a date into the booking page; changed, their files then ran 14 of 14.

**After the lead's four rulings, on fe72f3f7:**

```
pnpm lint       Checked 2706 files. No fixes applied.
pnpm typecheck  no errors
npx vitest run  Test Files  1 failed | 469 passed (470), Tests  1 failed | 3622 passed | 1 skipped
pnpm build      built
pnpm e2e        390 passed, 4 failed (25.5m)
```

**Not green, and not from this branch:**

- `stock/notice-kinds.test.ts`: a new fridge alert was not yet on the list of alerts. Later `claude/stage-5` has it.
- `e2e/devices.spec.ts` (two label journeys) and the bakery journey in `e2e/segments.spec.ts` fail the same way on an
  untouched copy of `claude/stage-5` at b14c737b.
- The bill split journey timed out once and then passed 4 of 4.

Before that join, on the rulings alone: `vitest` 3558 of 3558, `pnpm e2e` 384 of 385. The one was a price warning
that `claude/stage-5` showed when an option was chosen, corrected there.

Attacked for the gate: payment callbacks and return addresses, payment links, card machines, booking holds and minimums,
the AI settings. No real payment company, card machine or model was tried. `bash deploy/test.sh` and `pnpm audit` were
last run before stage 5. `deploy/restore.sh` was changed since and only syntax-checked. CI does not run on this branch.

## 4. Not done

Nothing here is merged to `main` by this session. Open weaknesses are listed in `docs/SECURITY.md` under "Open". Those that
need work by somebody:

- People and roles can still be changed from a venue server (design in section 7, not built, as asked).
- Venue servers speak plain http: that is with another branch.
- On pages that are partly shared, the buttons are still shown to a one-Branch person; the page says why they will refuse.
- A scheduled report's file is not limited to the person it was sent to.
- A waste photo taken in the cloud for a venue Branch, before its record reached the venue, stays unprotected.
- A guest who types a regular's number is counted as that regular for the hourly limit (3 open orders a number still holds).
- Where no messaging channel is connected, consent asked on the join page stays asked.

Not tried: any real outside service, a real device, and load beyond the tests. A weakness nobody thought of can still be
there. No penetration tool was run.

## 5. Changes outside one module, and what is shared

The package is the whole system, so changes are spread. What other branches must know when they merge:

- `every-endpoint.test.ts` tries every new endpoint. A new route without a contract fails until listed with its guard. A new
  text column that looks like a secret fails until it is `_hash`, `_sealed` or listed with its reason.
- `wholeCompany: true` on an endpoint: the right must be held in every Branch. A page about such things gets `wholeCompany`
  or `sharedEdit` in its `route.ts`. `Me.wholeCompany` lists the rights that reach all Branches.
- A permission about money, pay, people or export belongs in `PASSWORD_ONLY` (`platform/actor.ts`): a PIN does not give it,
  and holding one makes a person subject to required two-step sign-in.
- A venue server's writes are checked (`splitWrites`). A new `'up'` table without a Branch is refused from venues unless
  listed; a new table only the cloud writes goes in `CLOUD_WRITES`.
- A change that is not tied to a Branch needs `wholeCompany` or a line with its reason in `every-endpoint.test.ts`.
- `ctx.requireEverywhere`, and `heldEverywhere` moved to `platform/actor.ts`.
- `apps/bridge/src/address.ts` and `devices/application/hardware.ts` hold the same address rule: change both.
- `services.side`: for a query made while a request holds its transaction.
- `protectFile` refuses published files and other people's uploads. `hasFile` is new. `?public=true` uploads need
  `catalog.manage_menu` or `identity.manage_company`.
- `csvRow` and `csvCell` in `@mubinflow/core` for every CSV file.
- `Id` in contracts gives lower case. `confirmTwoStep` takes an optional `currentCode`.
- The guest code sender moved to `platform/guest-codes.ts`; `setGuestCodeSender` from ordering still works. Guests send
  through it too.
- Exports added: `servedBefore` (guests), `mayWorkAt` (identity).
- Migrations: `0020_platform_file_uploader`, `2190_ordering_unproven`, `2191_guests_join_request`,
  `2192_compliance_incident_sealed`. The last three alter or add to tables made after the platform range, which a number in
  0020-0029 cannot do on a fresh database.
- `claude/guest-rest` changes the same shop code (`send.ts`, `ShopSettings`): expect a conflict there. Keep both: their
  capacity per quarter hour, and `openForNumber`, `judgeUnproven` and the `unproven` mark from here.
- Also touched: `deploy/install.sh`, `compose.yaml`, `test.sh`, `docs/INSTALL.md`, `docs/modules/sync.md`, `ordering.md`.

## 6. For the lead to decide

- Decided by the lead and done here: staff earn nothing on their company's bills, and many bills of one guest by one
  person are reported. Decided and given to others: a taken-over till is disconnected at once; supplier links end.
- **Bank deposits:** one person who may confirm them can record and confirm the same one. Ask a second person, if wanted.

1. **Limits chosen without data:** 60 unproven orders waiting before the shop refuses; 3 open orders a number; 50 wrong
   table codes per Branch in 3 hours; 30 wrong PINs a day; 6 web bookings per number a day. (The 20 an hour is now a setting.)
2. **Who must use two-step sign-in** when required: everybody holding any office right, so accountants too.
3. **Venue server trust:** section 7.
4. **Supplier book:** a manager of one Branch may still add and change suppliers and prices, though importing them now needs
   all Branches. Ask for all Branches there too if supplier details should be the office's.

## 7. Design, not built: people and roles changeable in the cloud only

**The problem.** A venue server receives every person of the Company with their password and PIN fingerprints, and may
change people and roles. Whoever controls that computer can therefore make or take over an office account, and with it
reach the cloud. Short PINs and weak passwords can also be guessed from the copied fingerprints at leisure.

**What a venue needs without internet:** hire somebody for tonight, give a forgotten PIN again, stop somebody who was sent
home. It does not need to create managers, change office passwords or edit roles.

**Proposed: split by rights, checked by the cloud.**

| Record | From a venue server |
| --- | --- |
| A person without any `PASSWORD_ONLY` right, working only in that Branch | Create, change name, PIN and status |
| Their roles in that Branch, if the role has no `PASSWORD_ONLY` right | Add and remove |
| Password, email, two-step secret of anybody | Never |
| A person with office rights, or working in other Branches | Nothing |
| Role definitions | Never |

The cloud compares what is sent with what it has stored, in `splitWrites`, and sets refused rows aside for the owner. The
screens on a venue server say "Change this in the cloud" for the rest.

**Price for a venue without internet.** It cannot add or promote a manager, change a manager's PIN or password, or make a
new role until the line is back. A manager who forgets their PIN during an outage cannot approve voids on that till;
another manager must. Hiring, PINs and stopping a floor worker go on as today.

**What it does not solve.** The venue still holds the fingerprints it needs to sign people in offline. To narrow that:

| Further step | Price |
| --- | --- |
| Send a venue only the people who work in its Branch | A helper from another Branch cannot sign in there until synced |
| Never send passwords and two-step secrets to a venue | No office sign-in at the venue without internet, PINs only |
| Require six-digit PINs for people with approval rights | Slower approvals at the till |

The first and third are worth doing with the split. The second is for the owner to choose: it decides whether the back
office works in the venue during an outage.

**Pieces of work:** the rules in `splitWrites` with hostile-server tests for each row of the table; `only: 'cloud'` or a
venue-side refusal in the identity use cases; the People page on a venue server; who-gets-what for `identity.app_user`.
