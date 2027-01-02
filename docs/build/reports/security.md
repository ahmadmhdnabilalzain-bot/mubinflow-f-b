# Security review: report

## 1. Branch and last commit

`claude/security`, started from `claude/stage-2` and merged with it again at its commit 01e52dd. The code was last changed in
the merge f28b9cc; the commit after it adds only this report. Migration: `0020_platform_file_uploader.sql`.

## 2. What a user gets

The threats, what stops them, 20 weaknesses found and fixed, and what is still open: [docs/SECURITY.md](../../SECURITY.md).
The worst ones fixed:

- A manager could give themselves more rights, or take over a colleague's account.
- Enough sign-in attempts at once hung the whole server.
- Rights in one Branch changed money and menus of the whole Company.
- A tampered venue server could run a script on the cloud's site, and change pay, bank and payment records.
- The booking page and the online shop could be used to flood a phone or the kitchen.

## 3. Proof

On the code of f28b9cc:

```
pnpm lint       Checked 986 files in 505ms. No fixes applied.
pnpm typecheck  tsc -p packages/core && ... && tsc -p .        (no errors printed)
pnpm db:types   Database is up to date / Wrote db-types.ts      (git status: clean)
npx vitest run  Test Files  89 passed (89)
                     Tests  835 passed (835)
pnpm build      ✓ built in 761ms
```

On 0ad90a1, the commit before the last merge, which changed only `docs/HANDOVER.md`:

```
pnpm e2e        78 passed (4.9m)
bash deploy/test.sh mubinflow:sec   12 ok lines, "All good"
pnpm audit      2 vulnerabilities found. Severity: 1 low | 1 moderate
```

CI does not run on this branch: it runs on `main` and on pull requests, and none was opened.

## 4. Not done

Nothing here is merged to `main`. Open weaknesses are listed in `docs/SECURITY.md` under "Open". Of those, the ones that
need work by somebody:

- People and roles of office accounts can still be changed from a venue server (the known point). A fix needs a design choice.
- Venue servers speak plain http.
- Two-step sign-in cannot be required, and there is no password reset.
- Marketing consent from the join page is not confirmed by the number's owner.
- Incident health details are not encrypted.
- Buttons that now answer "not allowed" to a person with rights in one Branch only are still shown.
- A few low points: feedback, correction requests, list of accounts, tips, task and waste photos.

Not tried: any real outside service, a real device, and load beyond the tests. The review read the code of each area with
helpers working in parallel; a weakness nobody thought of can still be there. No penetration tool was run.

## 5. Changes outside one module, and what is shared

The package is the whole system, so changes are spread. What other branches must know when they merge:

- `every-endpoint.test.ts` tries every new endpoint. A new route without a contract fails until listed with its guard. A new
  text column that looks like a secret fails until it is `_hash`, `_sealed` or listed with its reason.
- `wholeCompany: true` on an endpoint: the right must be held in every Branch. Add it to new company-wide actions.
- A permission about money, pay, people or export belongs in `PASSWORD_ONLY` (`platform/actor.ts`), so a PIN does not give it.
- A venue server's writes are now checked (`splitWrites`). A new `'up'` table without a Branch is refused from venues unless
  listed; a new table only the cloud writes goes in `CLOUD_WRITES`.
- `services.side`: for a query made while a request holds its transaction.
- `protectFile` refuses published files and other people's uploads. `hasFile` is new. `?public=true` uploads need
  `catalog.manage_menu` or `identity.manage_company`.
- `csvRow` and `csvCell` in `@mubinflow/core` for every CSV file.
- `Id` in contracts now gives lower case. `confirmTwoStep` takes an optional `currentCode`.
- Also touched: `deploy/install.sh`, `compose.yaml`, `test.sh`, `docs/INSTALL.md`, `docs/modules/sync.md`.

## 6. For the lead to decide

1. **Branch-only roles.** A manager of one Branch can no longer change shared menus, recipes, loyalty or guest imports. If
   they should change a menu used only by their Branch, that needs a rule per menu.
2. **PIN sessions** no longer manage people, even for an owner at the till.
3. **Limits chosen without data:** 20 online orders an hour before staff must accept, 60 before new ones are refused; 50 wrong
   table codes per Branch in 3 hours; 30 wrong PINs a day; 6 web bookings per number a day.
4. **Venue server trust:** whether people and roles become changeable in the cloud only.
5. The audit on `claude/stage-2` lists installer faults (offline install, roll-back) that this package did not touch.
