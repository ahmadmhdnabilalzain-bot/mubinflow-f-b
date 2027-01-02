# How a sub-session works on MubinFlow

MubinFlow F&B is one system that runs a UAE restaurant, café, bar or nightclub. Owners are not technical. It will be sold, so
it has to be correct and easy to use. You build one package, alone on your own machine. Other sessions build other packages at
the same time. The lead session reviews and merges.

## Start

1. Your branch starts from the integration branch. Check that `docs/build/README.md` exists in it.
2. `bash scripts/workspace.sh 1`: starts PostgreSQL, writes `.env`, installs, fills the database.
3. Read `CLAUDE.md` (binding), `GLOSSARY.md`, `docs/ARCHITECTURE.md`, `docs/HANDOVER.md`, the `docs/modules/*.md` of every module
   you touch, and the `identity` module from contract to screen to test: it is the example to copy. Read your part of the checklist
   in `docs/research/03-competitors-and-feature-checklist.md` section 7.

## Build

- Cover every must-have and expected item of your part. Depth first: a smaller thing that fully works beats a wide one that half
  works. Work in vertical slices: rule and unit test, migration, use case and database test, screen, texts in both languages.
- **Commit each slice and push it to your own branch at once.** Your machine can be replaced, what is not pushed is gone.
- Stay in your own module's folders. A change in something shared (`packages/core`, `contracts/src/shared`, `apps/web/src/shared`,
  `platform`, `scripts`, config) is small, additive and listed in your report. Another module's code: only its `index.ts` exports
  and events. If it lacks something you need, add a small export there and list it.
- No new dependencies. If one seems unavoidable, leave it out and say why in the report.
- Number new migrations inside your range. Never edit one that is on the branch you started from.
- Every endpoint names the right permission. Every list and record is checked against the branch and company. Money, stock and
  safety rules are enforced on the server, never only on the screen.
- The screens are the product. Before building a page, think about who uses it, on what device, in which hurry. The first thing on
  the page answers the question they came with. Defaults that are right for most venues, few fields, no jargon.
- Permissions shown in the role editor need English and Arabic names, as in `identity/permissions.ts`.
- A law figure needs a start date and a source in `packages/uae-rules`. Uncertain in the research means a setting that asks.
- The core modules exist now. Read the `docs/modules/*.md` of every module you touch, and use their `index.ts`.
- Read "Server rules" in `CLAUDE.md` again: a venue can run on its own server, cut off from the cloud. Everything people do
  during service must work there. Your module gets a `two-servers.test.ts` with `createTwoServers()`.
- Which rows reach a venue server is decided by the column `branch_id`, not by 'up' or 'both' alone (proven in
  `sync/who-gets-what.test.ts`, described in `docs/modules/sync.md`):
  - a row with the venue's own `branch_id` travels both ways; with another branch's `branch_id` it never comes down;
  - no `branch_id` and 'both': every venue gets it. No `branch_id` and 'up': no venue gets it;
  - a table without `branch_id` follows its parent row. 'up' also stops a venue from writing rows of other branches.
  - What a venue needs to see of all branches must not use the column name `branch_id` (use `sold_at_branch_id` and the like).
  A row that reaches a venue must not have a foreign key to one that does not.
- Event handlers run only on the server where the event happened. The other side gets `sync.rows_arrived {table, ids}`. Work
  of the whole company is `only: 'cloud'` or checks `runsCompanyWork(ctx)`; a handler that changes records of every branch
  uses `branchesRunHere(ctx)`. Schedules say `each: 'company' | 'branch' | 'server'`.
- A row with a `platform.stable_id` is inserted with `.onConflict((c) => c.doNothing())` without columns, or after a lock.
- Files with personal or confidential content: `protectFile(ctx, fileId, '<permission>')`.
- Secrets: `ctx.seal()`, `ctx.keyedHash()`. Public endpoints: `limit`. Addresses for guests: `services.guestUrl()`.
- Outside companies (payment, WhatsApp, delivery apps, phone systems) sit behind a small interface in `infrastructure/`, with
  the real one and a built-in test one. Without keys the real one stays off and says what is missing. Say plainly in the
  report which real connections were never tried against the real service. Verify incoming webhooks by signature.
- Your test seeds a realistic evening, not three rows.
- The demo restaurant (`apps/api/src/demo/`, `pnpm seed`) shows filled screens: add what your module needs there, through your
  endpoints, and look at your pages with it (`pnpm db:reset && pnpm seed`, then build and `pnpm shots`). The story is
  played step by step in `evenings.ts` (`House`, `Moment`, `Crew`). A full seed takes about five minutes, so run it only when
  you look at pages, and keep what you add light. `demo.test.ts` must stay under a minute.
- An empty page offers its first step with a button: `LinkButton` in `@/shared/ui` when it is on another page.
- Lists of ids may be empty in a query; the platform handles that.
- Add `docs/modules/<module>.md`, in the size of `docs/modules/reservations.md`.
- Modules are tested together in `apps/api/test/from-supplier-to-books.test.ts`: one thing followed through every module it
  touches, down to the trial balance. Two serious faults were found only there. Add one such test for your package's main
  path (`apps/api/test/<from>-to-<to>.test.ts`) and check the books to the fil.
- In `ordering.lines_sent` and `line_voided` a set menu is announced as itself and each dish in it. Together `lineId` and
  `part` are unique, `lineId` alone is not.
- Names exported from `packages/contracts` are shared by all modules. Give types a name that says the module's thing.
- `apps/web/src/shared/i18n/texts.test.ts` checks that every text and error code exists in both languages. Run it early.

- The side menu unfolds one group at a time. Browser tests open pages with `openFromMenu(page, 'Settings', 'People')` from
  `e2e/support/fixtures.ts`. Give a page a menu entry only when people look for it by itself; a tab on an existing page is better.
- A page about the whole company whose endpoints are `only: 'cloud'` gets `only: 'cloud'` in its `route.ts`. A venue's own
  server then points to the cloud. Inside a page, `useVenueLink()` from `@/entities/server` tells.
- Ordering itself checks the law on alcohol and shisha (`serve_<reason>`). Test venues that sell them need the licence flags.
- Lists that show when something was made need `createdAt: ctx.now.toISOString()` in the insert, not the database's default.


## Prove

- Tests for what can go wrong: concurrent changes, repeated events, rounding, past midnight, wrong branch, missing permission,
  other company. Not tests that only repeat the code. The test clock does not move by itself: `t.clock.advance(...)`.
- One browser journey per main task in `e2e/<module>.spec.ts`, and your pages added to the accessibility and phone check in both
  languages, in your own spec file, as `e2e/identity.spec.ts` does it. Numbers and units are joined by non-breaking spaces: use `\s`.
- Look at your pages with `pnpm shots /your/pages` (after `pnpm build`) and the Read tool: desktop and phone, English and Arabic,
  with realistic data. Fix what looks wrong.
- Before you finish, merge the newest integration branch the lead names, then on your final commit: `pnpm lint`, `pnpm typecheck`,
  `pnpm db:types` without a diff, `npx vitest run`, `pnpm build` and the whole `pnpm e2e --trace off`. All must pass. Never skip,
  weaken or delete a test. A test that fails only sometimes is a fault to find, not bad luck.
- Then read your whole diff once as a strict reviewer and fix what you find.

## Limits

Push only to your own branch. No pull requests, no comments, no merging: the lead does that. Write to no other outside service.
Never put real names, emails or secrets in code, tests or commits. Commit messages say why and end with the two lines your session
gives you. Do not open further sessions. Nobody watches your session, so do not ask questions: decide, and list it in the report.

## Report

Write `docs/build/reports/<package>.md`, push it with your last commit, and repeat it as your last message:

1. Branch and last commit.
2. What a user can now do, in a few lines.
3. Proof: the final lines of lint, typecheck, vitest, build and e2e as printed.
4. Items of your part that are not done, each with the reason. An item that only half works is not done.
5. Changes outside your module, and what you exported for others (signatures).
6. What the lead must decide or another module must do for yours to work.
