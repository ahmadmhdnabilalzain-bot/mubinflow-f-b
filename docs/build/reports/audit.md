# Audit of MubinFlow F&B: report

## 1. Branch and last commit

`claude/audit`, started from `claude/stage-2` at 7edd9f8. Documents only; no code changed. The last commit is the one that adds this report.

## 2. What you can now do

- [docs/CHECKLIST.md](../../CHECKLIST.md): every one of the 298 items with state, proof and what is missing; the 27 requests, the authority rules and the venue types; counts at the top; the ten most important gaps; contradictions; and screens that promise what does not exist.
- The faults met on the way are below, with how to repeat them.

Of 298 items: 80 done, 118 partly, 50 missing, 50 being built. Of 122 must-haves: 47 done, 53 partly, 1 missing, 21 being built. "Done" here means on `claude/stage-2` with a named test, not merged to `main`.

## 3. Proof

Run on `claude/stage-2` at 7edd9f8:

```
pnpm lint       Checked 978 files in 475ms. No fixes applied.
pnpm typecheck  tsc -p packages/core && ... && tsc -p .   (no errors printed)
npx vitest run  Test Files  83 passed (83)
                     Tests  794 passed (794)
pnpm build      ✓ built   (exit 0)
pnpm e2e        78 passed (5.0m)   (exit 0)
```

`pnpm db:reset && pnpm seed` made the demo restaurant, and pages were looked at with `pnpm shots` and a Playwright script.

**Reproduced** by a temporary test (removed afterwards, not committed) or in the browser:

```
R1 tickets while held (first day): 1  tickets on kitchen screen at due time: 0
R2 allergies on target order: []  cashew dish: accepted without any allergy question
R3 ticket state after tapping each line: ready   (allergies ["milk"], "I saw the allergy" never pressed)
R4 lines after retry: 2        (same confirmed add sent twice without a request key)
Guest phone, one Hummus at AED 28.00: "5% VAT is added", "Send to the kitchen · AED 28.00"
```

R4 shows only the server half: it adds the lines twice when no request key is sent. That the till sends none after an allergy confirmation was read in `order-screen.tsx`.

## 4. Not done in this audit

- The checklist was read by several readers working in parallel. I re-checked the gravest findings and a sample of the cited tests, not every row. A `done` means the code was read and a named test exists; some were judged by the test's name.
- Only `claude/stage-2` at 7edd9f8 was run. No other branch was built or tested, and their rows can be out of date: they kept moving.
- Nothing was tried on real hardware, a real phone or a real outside service.
- Arabic wording quality was not reviewed, and only a few pages were looked at by eye.
- Faults other than those marked reproduced were found by reading.

## 5. Changes outside documents

None. Two files: `docs/CHECKLIST.md` and this report.

## 6. For the lead to decide

1. Fix before any venue: the allergy faults (A2, A3, A4), pre-orders vanishing (A1), gift card bookkeeping (B3), the VAT sentence (D1), the buyer address at the till (D2), the duplicate order (E1). No branch had changed the 18-hour filter, the VAT comparison or the offline install when read; gift card money is still not booked anywhere (`claude/setup` books only imported opening balances).
2. Fault B1 (guest codes never sent) is fixed on `claude/stage-2` at 7cddc8c, pushed during the night.
3. Wire `claude/devices` to the till before merging it (A10).
4. Decide which is right: glossary or screens on "Bill" and "dish"; drinking age 18 or 21 in RAK.
5. Decide whether the venue type should switch features on, as the glossary and plan say.

## Faults, with how to repeat them

Numbers restart in each group and are the ones the checklist refers to.

### A. Till, floor, bills, menu, controls, kitchen (7.1 to 7.6)

All found by reading code; none was executed unless marked. "Sure" = the code path is unambiguous.

- **A1.** [Reproduced] **A pre-order can vanish from the kitchen screen (sure).** api:ordering/application/kitchen.ts:485 lists only tickets with `sentAt` in the last 18 h; release does not change `sentAt`. Repeat: order in the online shop for 2 days ahead (up to 7 allowed, domain/guest.ts:26), or a phone order for tomorrow evening sent this morning. When released it is not on the KDS.
- **A2.** [Reproduced] **Merging tables or moving items drops the table's allergies (sure).** api:ordering/application/orders.ts:238-355 copies only covers; allergies, note and guest stay on the closed or source order. Repeat: set "nuts" on T1, "Move items" everything to T2: no banner on the order or ticket, and new nut dishes are not stopped. Lines already confirmed keep their own mark.
- **A3.** **"Guests, allergies and notes" overwrites newer data (sure).** web:features/ordering/order-dialogs.tsx:309 and 352 send allergies and note as they were when the dialog opened. Repeat: open it on two devices; A adds "nuts" and saves; B saves a note: nuts is gone.
- **A4.** [Reproduced] **Allergy acknowledgement can be skipped (sure).** Tapping each dish line (web:features/ordering/ticket-card.tsx:95-97, `bumpLine`, kitchen.ts:298) takes a new allergy ticket to ready without pressing "I saw the allergy".
- **A5.** **Due time of a pre-order is shown nowhere to staff (sure).** No `dueAt` in pos/tables tiles, order screen, ticket card or order history. Repeat: create a phone order with "Wanted at".
- **A6.** **"Max quantity" of an extra cannot be used (sure).** Editor offers it (web:features/catalog/group-dialog.tsx:240) but item-sheet.tsx and guest/order/item-sheet.tsx always send qty 1.
- **A7.** **"Repeat the last round" after the bill was shown is not flagged (sure).** lines.ts:473 never calls `markChanged` (nor does send): no "changed after the bill" warning, and the table still reads "Bill asked".
- **A8.** **"Sold out" unreachable from a paired kitchen or waiter screen (fairly sure).** pos-header.tsx:79 hides the office link on devices and has no sold-out tab; the only way is switch person, sign in, side menu. /sold-out is listed only in the console menu.
- **A9.** **Stations ask for a printer that nothing uses on stage-2 (sure).** web:pages/console/stations; fixed only on claude/devices.
- **A10.** **claude/devices is not wired to the till (fairly sure).** No caller of `setReceiptPrinter`, `setCardTerminal` or `startTerminalPayment` from payments; a cash sale or "Open drawer, no sale" opens no drawer. Worth checking before merge; the branch was still moving.

### B. Guest ordering, online, delivery, bookings, guests (7.7 to 7.12)

- **B1.** [Fixed on stage-2 at 7cddc8c] **Guest phone codes never sent in production.** `setGuestCodeSender` (apps/api/src/modules/ordering/infrastructure/codes.ts:12) is defined and exported but called nowhere; with `env=production` `guestCodeSender` returns null (codes.ts:23-27), so `canKnow` is false and "been here before?" is hidden. Repeat: run production build, connect SMS in Settings, scan a table code. inbox already exports `sendSignInCode`.
- **B2.** **Prepaid passes are sold but cannot be redeemed.** `spend` (guests/application/value.ts:154) is only called for gift cards and store credit (payments/application/pay.ts:122); payments/http/routes.ts:66 rejects kind `pass`. Repeat: /guests/credit, issue a pass, try to use it at the till.
- **B3.** **Gift card and store credit issue never reaches the books.** `guests.credit_changed` is emitted (value.ts:47) and has no subscriber (ledger/index.ts:29 listens to points only). Spending one posts a debit to `gift_cards`/`store_credit` (ledger/domain/posting.ts:56-71), so the liability goes negative. Repeat: issue AED 100, pay a bill with it, look at account 2310. No money is recorded in any drawer at issue either.
- **B4.** **Web booking asks for a deposit nobody can pay.** pages/guest/book/page.tsx:79-83 shows "Deposit requested" and a no-show fee; there is no pay button and no fee is ever charged. Repeat: add a deposit rule, book at /book/<branch>.
- **B5.** **Blocked guest is not flagged where it matters.** Block a guest, attach to an order or book them: no warning on the order or host screen.
- **B6.** (claude/delivery) **Driver tracking link uses the staff browser's address**: D: web:pages/console/drivers/page.tsx:168 `window.location.origin`. On a venue server this is a LAN address a guest cannot open; other guest links use `guestUrl()`.
- **B7.** (claude/delivery) **Driver cash is in no till shift**: D: channels/application/drivers.ts:36-44, `setDriverCashDesk` never called. Repeat: deliver a cash order, take the cash, count the drawer; the shift does not expect it.

### C. Bars, stock, recipes, purchasing, branches (7.13 to 7.17)

All found by reading code; none was run.
- **C1.** A short delivery blocks reordering for good. `apps/api/src/modules/purchasing/application/orders.ts:177-181` allows cancel only for awaiting_approval/approved/sent, `:206-212` still counts the missing quantity of `partly_received` as on order; web `pages/console/purchasing/orders/page.tsx:201` hides Cancel. Repeat: set a reorder level, order 2 packs, receive 1, supplier never sends the rest: order cannot be closed and suggestions stay suppressed for that quantity.
- **C2.** Waste photo is write-only: `apps/web/src/pages/console/stock/log/page.tsx:146-155` uploads it; no screen reads `photoFileId`. Repeat: record waste with a photo, look for it.
- **C3.** Delivery photo is write-only: `apps/web/src/pages/console/purchasing/receive/page.tsx:172-179`; the "earlier deliveries" list (~:95-125) does not show it.
- **C4.** Supplier suggestion takes the most recently recorded price across all suppliers (`purchasing/application/orders.ts:~217-231`, `orderBy recordedAt desc`), not the cheapest. Repeat: record 10 AED for supplier A, then 20 AED for B: B is suggested.
- **C5.** Goods already past expiry are received without warning: `purchasing/application/receipts.ts:44-75` checks temperature only.
- **C6.** Arabic screen shows English: `apps/web/src/shared/i18n/locales/catalog/ar.json:303` `"offers.example": "Happy hour"`.
- **C7.** Alcohol and shisha ordered by staff raise no ID prompt (`minAge` is sent to the screen but nothing in `web:features/ordering` reads it).
- **C8.** Guest order pages take the first brand whatever was ordered: `api:ordering/application/guest/shop.ts:97`, `visit.ts:144`; also `web:pages/print/table-cards/page.tsx:143`.

### D. Money, staff, compliance, reports, authorities (7.18 to 7.22)

- **D1.** [Reproduced] Guest phone says "5% VAT is added" although prices include it. `apps/web/src/pages/guest/order/checkout.tsx:107` compares `priceBasis === 'inclusive'`, but the values are `all_inclusive | vat_inclusive | exclusive`. Repeat: company with TRN, default charges, open a table QR, add a dish, read the line under the cart.
- **D2.** The till's company form takes only name and TRN (`apps/web/src/features/ordering/bill-dialog.tsx:233-262`). With a TRN and a check over AED 10,000, issuing throws `buyer_address_needed` (`api:tax/application/issue-invoice.ts:34`) and nothing on the till can give the address. Below that, every e-invoice is "incomplete" (no address or emirate). Read from code, not run; I did not check what happens to money already taken.
- **D3.** Modifier names print in English only on the bilingual invoice and receipt (`web:features/tax/receipt.tsx`, `line.options`; `packages/contracts/src/tax/index.ts:59` has no `nameAr`).
- **D4.** In a RAK-only company an alcohol item gets minimum age 18 (`api:catalog/application/items.ts:292, 336`), while serving rules say 21 (`packages/uae-rules/src/safety.ts` SERVING).
- **D5.** No screen at the till or kitchen reads `minAge` or asks for ID when alcohol or shisha is added (grep of web:pages/pos, features/ordering).
- **D6.** Send button on the guest phone totals goods plus delivery only (`checkout.tsx:101`, server agrees at `ordering/application/guest/send.ts:202`), so added service charge or fee is not in the amount shown.

### E. Hardware, platform, onboarding (7.23 to 7.25)

- **E1.** [Server half reproduced] **Till can add an order twice.** `web:features/ordering/order-screen.tsx:169` sends no fixed request key after an allergy confirmation (`confirmed ? {} : { requestKey }`), and the key at line 147 lives only in memory while the basket is kept in localStorage (`basket.ts`). Repeat: add a dish with an allergy, Send, confirm, drop the answer after the server has stored it, Send again and confirm: lines are added twice. Same after a page reload with a lost answer. Found by reading; not run.
- **E2.** **Offline install does not work.** `docs/INSTALL.md:15` saves only the `mubinflow` image for computers without a registry; `deploy/compose.yaml:24,64` also needs `postgres:16-bookworm`. Repeat: on a clean machine without internet, load image.tar and run `./install.sh`.
- **E3.** **Update without way back.** `deploy/update.sh:16-21` rolls back only if the migrate step fails. If the new app migrates but does not become healthy, `.env` already names the new image and nothing reverts. Contradicts `docs/INSTALL.md:26` "a version that cannot start leaves the old one running". `deploy/test.sh` tests only a broken migration.
- **E4.** **"Paused" branch status does nothing** (`web:features/identity/branch-dialog.tsx:92`). Repeat: set a branch to Paused; it sells and takes guest orders as before (no code reads `paused` on a branch; only `closed` is filtered). Not run.
- **E5.** **Table cards have no logo** although the brand has one and the printed menu shows it (`web:pages/print/table-cards/page.tsx:144` uses names only; compare `pages/print/menu/page.tsx:48`). PLAN request 4 says "with table name and logo".
- **E6.** **No password reset.** No endpoint or screen for a forgotten password, and no recovery for a lost two-step phone (`packages/contracts/src/identity/index.ts`). An owner who forgets it is locked out.
