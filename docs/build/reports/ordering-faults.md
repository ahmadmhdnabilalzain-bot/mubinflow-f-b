# Ordering faults: report

## Audits 4, 5 and 6, the urgent guest faults and the open-faults rows, on `claude/stage-5`

### 1. Branch and last commit

`claude/ordering-faults`, code at `650df16d` (this report is the commit after it).

### 2. What a user can now do

- A guest states an allergy before or after ordering. After ordering it reaches the running order, the cook has to
  confirm it, waiters are told what was already served, and the phone says "the kitchen knows" only on the server's
  answer.
- A lost answer, also followed by a reload, orders, books, buys or cancels once: table, shop, kiosk, table booking,
  gift card, beach place, dish cancellation, new table code.
- A set meal says what it contains, and each of its dishes warns only of what is in it.
- A new table code ends the visits of phones on the old card (asked, yes by default).
- Phones offer paying only while it works. Table cards say only what a phone can do, and the pages with the switches
  name the printed cards that are now wrong.
- A saved, unsent line goes at the price of that moment, after the waiter saw both. Keeping the old price takes the
  right to change prices.
- An unconfirmed card payment is marked on the floor and the order.
- A manager sees what is asked on any page, with dish and money, old and new where something changes, for every kind
  of approval.
- The guest's phone takes an extra twice; paid food that is ready still names its table; cashier, waiter and cook
  land on their work screen after e-mail sign-in; a cook receives a delivery without seeing prices.

### 3. Proof

On `650df16d`, one run, output of the run script:

```
 Test Files  486 passed (486)
      Tests  3698 passed | 1 skipped (3699)
vitest exit 0
lint exit 0
tsc exit 0
build exit 0
  415 passed (24.6m)          (pnpm e2e --trace off)
e2e exit 0
All good                      (bash deploy/test.sh on a fresh image)
deploy exit 0
```

Each fault has a test that was seen to fail before its correction.

### 4. Not done

- `claude/urgent-guest` was not pushed: this session may push only its own branch. The commit for `main` was
  `a72f2da9`; the lead has since brought it there.
- Gift card and beach place are kept by content: the same form sent again is the same order, a changed one is new.
- A payment's number at the till was lost on reload; `claude/till-faults` has since kept it.
- Cards printed before `650df16d` were never recorded, so they are not named as wrong until printed once more.
- Not listened to: the kitchen's chime for an allergy told on a ticket already on screen.
- Nothing was tried on real hardware or a real phone. The Arabic was not reviewed by a native speaker.
- The queue from the competitor sweep is not started: allergy and diet filter, suggestions from what is bought
  together, review after paying, and E6, E21, E7, E4 of `docs/EXTRAS.md`.

### 5. Changes outside the module

- floor: visits ended with a new code (`application/visits.ts`), `replaceCode` takes `endVisits`.
- payments: `billsInDoubt`; purchasing: `/purchasing/receiving` and prices filled for those who may not see them.
- identity: approval descriptions (`describeApproval`); each module with an approvable action has
  `application/approval-subjects.ts` (catalog, channels, devices, nightlife, payments, purchasing, reservations,
  segments, tax, ordering). guests and ledger gained lookups by id for it.
- Guest pages (booking, gift card, beach, ordering); web `shared/lib/sending-key.ts`; `ConfirmDialog` takes children.
- Help texts added for two pages that had none.
- Migrations 1209 and 1210.
- One expectation changed in `e2e/floor.spec.ts`: it asserted "order and pay" on a card of a venue with no online
  payment, which was the fault.

### 6. For the lead

1. A new endpoint with `approval: true` needs a `describeApproval` entry, or `identity/approval-figures.test.ts`
   fails.
2. `addLines` and `send` are now approvable (to keep an old price).
3. Open-faults rows corrected here and ready to be tried: 4, 33, 48, 105, 107, 113, 134, 253.

## Second package, on `claude/stage-4`: points 1 and 2

- **Audit 2, day 2:** the ID question shows when a waiter accepts a guest's phone order (browser journey); a write-off
  announces `ordering.discount_given` with who and why; the pay screen of a bill of 0 offers "Close, nothing to pay".
- **Kitchen paper:** a pre-order's ticket says when it is wanted. An allergy told after printing gets an "ALLERGY TOLD"
  page (new event `ordering.allergy_told`), and "print again" writes the ticket with what is known now.
- Practice orders stay out: no paper, no ID in the compliance log, no table to clear, not a guest's last visit.

**`claude/stage-4` is not green by itself.** It did not start at all (the practise-mode wrapper dropped the public routes of
segments; fixed here in `practice-guard.ts`). These fail the same way on a clean copy of it and are left to their owners:

- vitest: `every-endpoint.test.ts` (`segments.quote_send.link_key` not listed), both `operator/plan-lists.test.ts` (new
  segments and notices endpoints and pages are in no plan), `demo.test.ts` "leaves no job or event undone"
  (`notices.plan` deliveries still pending).
- browser (8): channels driver journey; guests sign-up and both accessibility checks; purchasing send by email;
  reservations guest booking and both accessibility checks.

`sync/recovery.test.ts` ("loses nothing the venue has") is unreliable: it failed one run in three on a clean stage-4, and
two in three here. Somebody should find out why.

Here, on the final code: lint, types and build clean, `pnpm db:types` no diff; `npx vitest run` 1956 passed, 5 failed;
`pnpm e2e` 150 passed, 8 failed. Every failure is one listed above.

## Fourth package, on `claude/stage-5`

- **7.5:** given way to the other session's work. My two 7.5 commits were reverted; on top of their deposit slips there
  is a reminder for a deposit with no slip and the slip's amount held against the drawer's.
- **Table cards and phones (7.7):** cards say room or sunbed and carry the brand colour; a test renames and moves a
  table; a waiter can be asked to confirm the first order of a free table; the venue's review page after our own
  question; a second code on the card for venue Wi-Fi without internet; guest pages built for Chrome 90 and Safari 15.4.
- **Delivery apps (7.9):** a wrong price is not accepted by itself; an unanswered order is raised again with a message;
  matched names with their dishes; complaints with pictures.

Still "partly": 7.7.4 (no real old phone here to try it on) and 7.9.3 (delivery-app and WhatsApp accounts). For the
lead to decide: "A waiter confirms the first order" is not the usual setting. I would make it so; it changes how running
venues behave and what 11 existing tests expect.

Proof on b76e021e (newest `claude/stage-5` merged):

```
pnpm lint, pnpm typecheck   clean
pnpm db:types               no diff
npx vitest run              Test Files 373 passed (373), Tests 2803 passed (2803)
pnpm build                  built
pnpm e2e                    4 failed, all others passed
bash deploy/test.sh         All good
```

The four browser failures were one fault of mine, a group of alerts without a name. After the fix: web tests 150 passed,
`e2e/identity.spec.ts` and `e2e/insights.spec.ts` 20 passed. The whole browser suite was not run again after that text.

## Third package, on `claude/stage-5`

- **Checklist 7.1, 7.2, 7.6:** every "partly" row of mine is finished or names what it waits for: save a table's order
  without sending, favourites, a shared screen signs out, a leave-by time per table, an alert for a table that has not
  ordered, a full kitchen slows online promises.
- **Couriers of other companies** (7.10.4): quote, book, follow, cancel, cost against the sale, invoice check. A
  practice courier only, refused on a live system; a real one needs an account with that company.
- **Audit 3:** a guest's table order rings on every till until somebody opens it, also when it is paid first (fault 6);
  a first-time guest is added at the counter and the cup name stays (fault 18). A booking's occasion reaches the order
  (7.11.8). A paid delivery order no longer drops off the dispatch board before its food has left.

Proof on 1b15a7e6 (`claude/stage-5` at c1bf93b4 merged):

```
pnpm lint, pnpm typecheck   clean
pnpm db:types               no diff
npx vitest run              Test Files 2 failed | 310 passed; Tests 2 failed | 2568 passed
pnpm build                  built
pnpm e2e                    246 passed (15.1m)
bash deploy/test.sh         All good
```

The two failures (`security/money.test.ts` gift order, `operator/plan-lists.test.ts` page `supplier/:token`) are not in
ordering's files; both tests pass on a clean copy of the later `claude/stage-5` 6529f4ef. Not tried: a real courier, a
real phone for the push, a card reader, a scale. The new Arabic was not reviewed by a native speaker.

## Second package, points 3 to 7

- **Waiting tables** (7.2.13): a table not served or not billed after the minutes in Order rules raises an alert and says
  so on its tile.
- **Refund and pay-out limits** (7.5.1): above the limit on the money settings page a manager approves. Refunds of one
  bill are added up.
- **Options** (7.1.3): an option can ask one more question (one level), and a chosen option can be "on the side", on the
  till, the guest's phone, the kitchen screen and paper.
- **Curbside and drive-thru** (7.1.1): switched on in Order rules. A takeaway or phone order with optional `handover` and
  `car`, not a new channel, and "Car is here".
- **Deposit on an order** (7.1.11): booked through payments with the order as its reference, shown on the order, offered
  first on the pay screen.

Not done: delivery apps send no answers to an inner question; guests cannot choose curbside or pay a deposit from their
phone (they pay the whole bill); a cancelled order's deposit stays on `/pos/deposits` until a person gives it back.
Also seen and not changed: a phone booking's allergy note does not reach the order (audit 2).

Changes outside ordering: catalog (`follow_group_id`, migration 1205; follow-up groups in the sellable menu, sold-out
board and group editor), payments (`takeDeposit` takes an optional `orderId`; `depositLeftFor` exported; limits), guest
order pages (they ask the inner question), `packages/core/src/options.ts`, devices (a curbside line on paper).

Proof, with `claude/stage-4` merged a second time (bb3675c4), all on 781734b4:

```
pnpm lint, pnpm typecheck   clean
pnpm db:types               no diff
npx vitest run              Test Files 259 passed (259), Tests 2298 passed (2298)
pnpm build                  built
pnpm e2e                    198 passed (12.6m)
bash deploy/test.sh         All good (image built from deploy/Dockerfile)
pnpm audit --prod           1 low, 1 moderate, none high
```

The stage-4 failures listed under points 1 and 2 are gone on this newer stage-4. The one browser test that failed on the
first run of the merge found "Wanted at" twice, as the new phone panel says it too; the test now reads the order's own
line. The new dialogs were exercised in browser tests in English; their Arabic was not looked at by eye or reviewed by a
native speaker, and nothing was tried on real hardware.

## After the first report: merged with `claude/stage-3`

**One more fault, reported by the lead, fixed:** cancelling part of a sent line gave nothing back to stock or cost of sales,
because the cancelled part has a line id stock had never seen. `ordering.line_voided` now has an optional `sentAsLineId`,
which stock uses. `apps/api/test/cancel-to-books.test.ts` follows it to the ledger: part cancelled (several times), made
food, a line split between bills, menu figures, and a refund of one dish of a line. Three of its five tests failed before.
Stock that was already wrong before this fix stays wrong until counted.

Proof on the merged code (f876c45):

```
pnpm lint, pnpm typecheck   clean
pnpm db:types               no diff
npx vitest run              Test Files 116 passed (116), Tests 1057 passed (1057)
pnpm build                  built
pnpm e2e                    104 passed (6.6m)
bash deploy/test.sh         All good (image built at 15f2afe; only test files changed since)
pnpm audit --prod           1 low, 1 moderate, none high
```

Still open from this round: kitchen paper (now joined from `claude/devices`) shows a ticket's allergies but not when a
pre-order is wanted. The sections below are the first report, as of before these merges.

## 1. Branch and last commit

`claude/ordering-faults`, started from `claude/stage-2` and merged with it again (up to 29b48ad). All checks below ran on
e8b1772; the only commit after it adds this report.

## 2. What a user can now do

Audit faults, all fixed, each with a test that failed first: **A1, A2, A3, A4, A5, A6, A7, A8, C7, D4, D5, E1**.

- **Allergies** travel with moves and merges, cannot be wiped by a screen that is behind, and the kitchen has to say it saw
  one before anything on the ticket moves, also when it is told late. Other routes found and closed: accepting a guest's
  order, repeating a round, a yes given before a second allergy was told, a second phone at the table, a booked guest joining
  a table that has one, unsent dishes that could never be confirmed. Splitting a bill and moving a party to other tables
  keep the order, so nothing is lost there. A dish paid before it was sent is flagged to the kitchen.
- **Alcohol and shisha** ask for an ID once per order, on the till, the counter and when accepting a guest's order. The
  server refuses to send until then, and the answer is in the compliance log. Alcohol is 21.
- **Pre-orders** reach the kitchen and pickup screens on their day and show when they are wanted.
- A basket sent again after a lost answer or a reload is taken once.
- Extras can be taken twice. Sold out is on the till's top bar. A repeated round after the bill is flagged.

Checklist gaps closed: portions left while ordering (7.1.9); open price tested (7.1.6); hold a counter sale, a regular's
usual (7.1.7); served and to-clear tables (7.2.2); hold starters, fire all, fire in 10 minutes, rush (7.2.4); a sent dish's
seat (7.2.5); my tables (7.2.9); calls with sound on every till screen (7.2.10); long stays tested (7.2.12); price change
with approval (7.5.2); bank deposit tested (7.5.9); ready-to-hand-out list and all-day count tested (7.6.4); allergy
acknowledgement enforced and recorded (7.6.12).

## 3. Proof

```
pnpm lint       Checked 988 files in 587ms. No fixes applied.
pnpm typecheck  tsc -p packages/core && ... && tsc -p .   (exit 0)
pnpm db:types   no diff after the last commit
npx vitest run  Test Files  88 passed (88)
                     Tests  832 passed (832)
pnpm build      ✓ built in 764ms
pnpm e2e        85 passed (5.0m)
bash deploy/test.sh mubinflow:test   All good
pnpm audit --prod --audit-level high  2 vulnerabilities found: 1 low | 1 moderate (none high)
```

The demo restaurant seeds. Looked at with `pnpm shots` and a script: tables, kitchen with an unseen allergy, order screen,
ID question (English and Arabic), counter, sold out. This found the allergy banner unreadable on the night theme and a
till header that wrapped on phones; both fixed. Not every new dialog was looked at by eye.

## 4. Not done

Gaps still open in 7.1, 7.2, 7.5 and 7.6:

- 7.1.1 drive-thru and curbside: new order types for every module.
- 7.1.3 options inside options, "on the side".
- 7.1.7 an unsent basket at a table stays on the device it was typed on.
- 7.1.11 a deposit tied to an order (payments).
- 7.1.14 card, fingerprint, auto-lock (identity).
- 7.2.10 no push to a locked phone.
- 7.2.11 service charge by area or party size (tax; research C5 says it is restricted).
- 7.2.12 a limit per table or booking. 7.2.13 alerts for a table not yet served or billed.
- 7.5.1 amount limits for refunds and pay-outs. 7.5.2 approval by card or push. 7.5.9 bank slip follow-up.
  7.5.10 report access by date. 7.5.11 more fraud signals (reprints are on `claude/insights`).
- 7.6.8 automatic throttling.

Limits of what was built:

- Taking payment for alcohol that was never sent does not ask again; the till asks when it is tapped and when it is held.
- No kitchen ticket is printed on this branch. When `claude/devices` is joined, tickets and reprints must carry the
  allergies and the due time.
- Nothing was tried on real hardware or a real phone. The Arabic was not reviewed by a native speaker.

## 5. Changes outside the module

- catalog: `lineAmount` exported; the sellable menu gives the law's age for alcohol and shisha.
- compliance: `addIdCheck` exported as `recordIdCheck(ctx, input)`.
- uae-rules: `alcoholMinAge` is 21 also in RAK. Its test expected 18 and was changed on purpose (research 02, A2).
- web shared: `--color-on-danger` in the theme, used by the danger button. `entities/floor` (`shiftNow`,
  `useMyTables`); `useDueText` in `entities/order`. Small edits to the sections page, order history and counter texts.
- demo: the waiter answers the ID question; the cook says they saw allergies.
- Tests of others: `e2e/payments.spec.ts` and two ordering tests record an ID before a staff member sells alcohol; a till
  test was added to payments; the menu fixture's extra cheese can be taken twice.
- `apps/web/src/pages/guest` was not touched.
- Migrations 1201-1204.

Contract changes in ordering: `allergies` on update now **adds** (remove with `removeAllergies`); line input takes
`key` and `sawAllergens`; bump takes `sawAllergies`; move, accept, add and repeat take `confirmAllergy`; new endpoints
`idCheck`, `rush`, `setSeat`, `setPrice`, `tableCleared`, `repeatLastVisit`; new table state `served`; new permission
`ordering.change_price`. No event shape changed.

## 6. For the lead

1. Branches joined after this one: a test or screen that has **staff** send alcohol or shisha must answer the ID question
   first (`orderingApi.idCheck`), and one that bumps a ticket with an allergy must pass `sawAllergies`.
2. Decide the RAK age when the circular is seen (`SERVING` in `packages/uae-rules`).
3. Guest pages (`claude/guest-rest`): a line's `key` is now read by the server and must be a UUID if sent.
