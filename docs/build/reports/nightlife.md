# Report: nightlife

## 1. Branch and last commit

`claude/nightlife`. All proof below was run on the last merge of `claude/stage-2` (up to `01e52dd`, which brought only `docs/HANDOVER.md`). The commit after that merge changes only this report.

## 2. What a user can now do

- **Owner:** plan a night (date, doors, capacity, cover, drink credit, costs), publish it once its permits are held, keep the guest list, promoters and hosts, VIP table minimums by night, and read the profit of the night and what each promoter earned.
- **Door (phone):** search the list, let in with wristbands, take back in, count out, refuse with a reason, log the ID seen, charge the cover on a normal bill. Headcount against capacity is live on every door.
- **Bar (dark screen):** open a tab by name, card or table, add a drink in two taps, "Same again", move to a table, hold more on the card, use entry credit, comp within a nightly limit, drink tokens, handle a walk-out.
- **Floor:** book and seat VIP tables with a live "remaining" meter (also on the order screen), charge or waive the shortfall, shisha sessions with coal rounds and the permit's seat limit, cloakroom tickets, lost property, kept bottles with expiry.
- All of it works at a venue without internet.

## 3. Proof

```
pnpm lint        Checked 1026 files in 610ms. No fixes applied.
pnpm typecheck   tsc -p packages/core && ... && tsc -p .          (no errors)
pnpm db:types    no diff (git status clean)
npx vitest run   Test Files  88 passed (88)   Tests  829 passed (829)
pnpm build       ✓ built in 863ms
pnpm e2e         81 passed (5.3m)
```

Nightlife's own: `modules/nightlife/*.test.ts` (rules, use cases, two servers), `test/night-to-books.test.ts` (a night to the trial balance), `e2e/nightlife.spec.ts` (one journey, and both languages on desktop and phone with the accessibility check). Screens were looked at with `pnpm shots` on the seeded demo.

## 4. Not done

- **Card hold with a real card:** no terminal or payment company is connected. Staff pre-authorise on their own terminal and type the code; a practice hold exists outside production. It is a separate small interface (`CardHold`), not package 9's `PaymentGateway`, which only has pay-page payments. Topping up keeps the latest code only, so capture and release use that one.
- **Bottle service:** leftover storage works. Packages with mixers have no feature of their own: a set menu can be used, which I did not test for bottles, and the bar's one-tap grid does not show sets. No premium mark-up or bottle presentation.
- **Shisha rental deposit:** not built.
- **VIP table map:** tables are a list, not drawn on the floor plan.
- **Age at the door** is a prompt and a log. The server does not refuse an admission without an ID.
- **Tickets** are sold by staff only, not online. Nothing prints tickets or tokens.
- **Event drink pricing:** price rules have no date range, so one night can change cover and table prices but not drink prices.
- **Pour variance** belongs to stock; I added nothing.

## 5. Changes outside the module

- `ordering/index.ts` now also exports `openOrder`, `addLines`, `setTables`, `cancelOrder` (existing), and two new functions:
  - `repeatAndSend(ctx, orderId): Promise<void>`
  - `settleShort(ctx, checkId, reason): Promise<void>` (closes a part-paid check, the rest as a discount); texts `errors.nothing_to_write_off`, `errors.discount_in_the_way`.
- `payments/index.ts` exports `startCard`, `cardResult`. `compliance/index.ts` exports `addIdCheck`.
- `packages/uae-rules`: `nightlife.ts` with `doorAge(emirate, day, confirmedLower)`.
- `shared/ui/button.tsx`: the danger button's text is `text-surface`. White text failed contrast on the night theme.
- `features/ordering`: the order screen shows `OrderSpendMeter`; `PosHeader` has a "Night" entry for bars, lounges, clubs and shisha venues.
- `demo/nightlife.ts` (`holdTonight`), called at the end of the seed.
- Migration `2250_nightlife_core.sql`; `db-types.ts` regenerated. No new dependencies.

## 6. For the lead

- **VAT on a written-off walk-out:** the invoice shows only what was received. This needs a tax agent's word before a venue relies on it. The screen says so.
- **RAK door age:** 21 unless the owner ticks the reported 18.
- **Entry and shortfall items:** the owner must create two open-price menu items and choose them in Night settings. The setup wizard could do this.
- `docs/CHECKLIST.md` rows 7.13 still say "being built" or "missing" and should be updated after the merge.
- The demo restaurant has no alcohol licence, so its night shows no drink credit or alcohol tabs.
