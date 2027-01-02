# x-business: E90, E93, E86, E87, E85

## 1. Branch and commit

`claude/x-business`, code at `69f8c415` (stage-5 at `6a308024` merged in). Migrations 3430 to 3434.

## 2. What a user can now do

- **E90** `/compliance/fines`: every fine with the day to pay or object, reminders, objection and answer, paid once and booked to 6370, what stops the next one. A violation with a fine appears by itself.
- **E93** `/compliance/walk`: walk round with the phone past each paper and sign, a photo for each, asked again when a paper is renewed or after 30 days.
- **E86** `/money/partners`, `/money/my-share`: shares by month, statement from the books, money booked once. New role "Partner".
- **E87** `/money/sale-folder`: three years of totals, licences and contracts sealed, links that end, record of openings.
- **E85** `/reports/compare`: four figures beside similar venues, only agreeing companies, only from ten others.

## 3. Proof, on 69f8c415

    biome check .        Checked 3383 files. No fixes applied.
    typecheck            no errors
    pnpm db:types        Database is up to date, no diff
    vitest run           Tests  4 failed | 4414 passed | 1 skipped (4419)
    pnpm build           built in 12.39s
    pnpm e2e             13 failed, 610 passed (30.2m)

No journey of these five extras failed. **None of the failures was made by this branch, but they are not passing:**

- vitest: `devices.test.ts` three "kitchen paper" tests expect "ALLERGY: nuts" and get "tree nuts" (same on stage-5 `6a308024` before merging, and on an earlier stage-5 run alone).
- vitest: `security/every-endpoint.test.ts` does not name `PUT /stock/recipe-book/:id/steps/:language` (from stage-5).
- e2e: 12 journeys fail alone too, the same 12 on stage-5 `6a308024` without this branch: camera-link (ar), children, food-law pork sign, guest-extras building a dish, iftar, ordering waiter on a phone, outside-accountant (ar), payments two bills (ar), phone-assistant (ar), profit-tonight (en, ar), unsure-bill (ar).
- e2e: `channels.spec.ts:138` failed once in the full run and passed alone: `getByRole('row', { name: /Talabat/ })` matches two rows once the per-dish table has loaded. A race in the test, for whoever owns it.

## 4. Not done or not proven

- E93: the research names a duty to hang only a few items; the others are marked unsure on screen.
- E86: one profit for the whole company, not per legal entity or branch.
- E87: the fingerprint has no outside time-stamp. VAT returns, menus and payroll per person are not in the folder.
- E85: shows numbers only once ten companies of a kind have joined. Tried with made-up figures, and on screen with a faked answer.
- The five pages were looked at with test data, not with a full `pnpm seed`. The seed runs in `demo.test.ts`, which passed.

## 5. Changes outside these features, and exports

- Ledger: account 6370 "Fines and penalties", handler of `compliance.fine_paid`, `sealedBooks(ctx)` exported, partner payments followed by "reverse entry".
- Compliance: `branchPapers(ctx)` exported.
- Contracts: built-in role `partner`; rights `ledger.partners`, `ledger.partner_own`, `dealroom.manage`; event `compliance.fine_paid`; two notice kinds; plan lists; new module `dealroom`.
- `uae-rules`: `wall.ts`; `appliesTo` takes anything with `applies`.
- Platform: `log-safe.ts` hides sale-folder link secrets. The security test names the folder's file address.

## 6. For the lead

- Segments' E89 only has to keep setting `violation.fineFils` for fines to reach the book. E32 inspector mode was not touched.
- The failures in section 3 need their owners.
- Fines are not added back in the corporate tax paper by themselves.
