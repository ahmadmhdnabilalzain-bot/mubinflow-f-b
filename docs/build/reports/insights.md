# Report: dashboards, reports and alerts (`insights`)

## Fourth round (on `claude/stage-5`)

- Audit 3, items 14 and 22: a cash rounding column so reports add up; service, fee and rounding in the invoices sheet; help for 33 nested pages, and a browser test that opens every menu page looking for raw keys.
- Prime cost daily, full net profit per dish, complete printed reports, money value of bookings, a report builder, and a question box in both languages.

**Outside the module:** help texts of team, stock, purchasing and compliance pages; tax `InvoiceSummary` gained service charge, fee and rounding; segments export `eventValues`.

## Third round (planning ahead, on `claude/stage-4`)

**What a user can now do** (Reports): see how much of each dish to expect on a day and why; get that day's prep list and missing shifts; try a supplier price, portion or menu price change; see why one branch sells less than another; approve suggested price rises and dishes to take off. The discounts report names who gave money away, and catering no longer counts its guests once per part invoice.

**Not done**
- 7.11.9 is marked partly: no money value per booking, and catering guests do not raise the rota (events have no time of day).
- Branch causes leave out staff cost, waste and rent.
- Suggested actions cover menu prices and dishes only.
- The season is not counted until a venue has a year of sales.

**Outside the module**
- New exports: segments `eventDishes`, people `suggestedShifts`, stock `costsIf` and `dishCosts`.
- segments `catering.ts`: guests are named on the first invoice of an event only.
- `e2e/identity.spec.ts`: the two-step journey looks for the field's current label.

## Second round (alerts that reach people, scheduled reports, holiday comparison)

**Branch:** `claude/insights`. Code ends at the commit before this report. Merged in: `claude/stage-3` (`17978dd`) and `claude/supply-rest` (`b77b285`), the latter because its mail sender had to move to a shared place.

**Not all green: one test fails**, from the meeting of two other branches (first item under "For the lead").

**What a user can now do**
- Choose, for each kind of alert, how it reaches them: in the app, on the phone or computer even when closed (Web Push), by email, by WhatsApp or text; and set quiet hours that urgent alerts ignore. Under their account, with how to do it on an iPhone.
- Get the closing summary by email with its figures. The morning low-stock list goes the same ways, with the names by email.
- Have any report sent each day, week or month to chosen people, as Excel by email with a link that needs signing in. Each receives only what they could open.
- Compare a period with the same public holiday last year.

**Proof**

```
pnpm lint        Checked 1219 files. No fixes applied.                (final code)
pnpm typecheck   no errors
pnpm db:types    no diff                                              (at 3afc815)
npx vitest run   Test Files 1 failed | 124 passed (125)
                 Tests      1 failed | 1083 passed (1084)             (at 3afc815; later commits touch no code it runs)
pnpm e2e         105 passed (7.0m)                                    (at d5f3e01)
pnpm audit       1 low, 1 moderate
bash deploy/test.sh mubinflow:test   All good                         (final code)
```

CI does not run on this branch.

**Not done**
- Web Push was never tried against a real push service or an iPhone; the email service and WhatsApp only with the practice senders. No browser test presses "Turn on alerts": headless Chromium has no push service.
- WhatsApp and text carry the kind of alert and a link, not figures. The WhatsApp text `staff_alert` needs Meta's approval.
- The 2026 holiday dates come from news reports, disagree in places, and are marked as estimates.
- No custom report builder.

**Changes outside the module**
- Platform: `notices/` (module `notices`, migration 0040), `mail/` (sender moved from purchasing, account moved from `purchasing.mail_account` by migration 2402), `Ctx.notify` takes `away` and `fileId` and emits `identity.notification_raised`.
- Purchasing uses the shared account; its screens and API are unchanged.
- Inbox: text `staff_alert`; exports `canAlertStaff`, `sendStaffAlert`.
- Identity: the alert list leaves out kinds a person muted. People: exports `holidaysOf`. `uae-rules`: 2026 holidays.
- `contracts/shared/notices.ts`: every kind of alert with its short titles. **A new `notify()` kind needs a line there.**
- Account page, `public/sw.js`, one line in `stock/application/ingredients.ts` (email wording of the low list).
- Browser test harness: each test owner signs up from their own address (`playwright.config.ts` sets `MF_PROXIES=1`), because the suite passed the 100-per-hour sign-up limit.
- `.dockerignore`: `apps/bridge/package.json`. **Without it `stage-3` cannot build its image**, so its packaging check would fail.

**For the lead**
1. `apps/api/test/security/every-endpoint.test.ts`, "keeps secrets as fingerprints or encrypted": `purchasing.order_send.link_key` (supply-rest) is stored plain and the security branch does not list it. Its owner should hash it or list it with a reason. I changed neither.
2. The partial cancellation fault below was for `claude/ordering-faults`; I have not re-checked it.

---

## E25, lost sales

- `/reports/lost`: dishes marked sold out (what they usually sold in those hours), food cancelled after the kitchen kept it past its time, and parties who left the waiting list. Excel and print. Both languages.
- New: `insights.outage` (migration `2405_insights_outages.sql`), filled from `catalog.availability_changed`; `ordering` exports `abandonedAfterWaiting`, `reservations` exports `turnedAway`. Demo restaurant shows one evening of it.
- Proof, on `d40a315a`: vitest 3770 passed, 1 skipped (497 files); browser tests 438 passed; build ok. Screens looked at in English (phone) and Arabic.
- Not seen by the meter: a dish never marked sold out, single options, a caller told the evening is full. Nothing before the day it is installed.
- The container install test was not run on this code.

## E26, plans

- `/reports/plans` for those with `ledger.view`: other opening hours, other wages, one more branch, against the last four full weeks of one branch. Both languages. No new tables.
- Sales are not guessed for hours no branch of the venue has been open: only the added wages and the daily sales that pay for them are shown.
- Assumed, and said in `docs/modules/insights.md`: wages spread evenly over the selling hours; opening hours read from what sold, as the venue does not record them.
- The browser journey covers only the empty page (a new test venue has no past days). The filled screen is covered by `plan.test.ts` and was looked at on a 21-day demo restaurant.

Full run on `95a42105`: lint and types clean, vitest 3966 passed and 1 skipped (540 files), build ok, browser tests 502 passed and 4 failed. None of the four is in insights. `guest-rest:69` and `venue-booking:205` pass on the later `claude/stage-5` (`5fe8fa29`); `operator:204` (Arabic) passed when run again; `guest-weight` still fails there (95,116 bytes, limit 88,000), and no insights text or code is in the files the guest page loads.

## Offline branch (faults 273 and 276)

- Done: Home, reports, the profit page and the scheduled report's message name a branch whose server is silent and since when; after closing the cloud says the day has not come in; a venue's server shows its one branch by name.
- Proof, on `aa727a39`: two-server tests (written first, failed, then passed); vitest 4179 passed, 4 failed, 1 skipped; browser tests 538 passed, 6 failed; lint and types clean, build ok.
- The failures, none from this work: `plan-lists` (`/public/treats` missing), `texts.test` (two ordering errors without text), two in `guest-account.test`, `food-law:27`, `publicpage:84` (both languages) and `guest-weight` also fail on `claude/stage-5` `3e304101`; `operator:205` (both languages) fails only in the full run and passes alone.
- The screens were tested with the server's answer stood in (no venue server in the browser tests).

## First round

## 1. Branch and commit

`claude/insights`. Code and the merge of `claude/stage-2` (`01e52dd`) are at `8ac26a7`; the commit after it changes only this report.

## 2. What a user can now do

- The owner opens the home page on a phone and sees: today against the same day last week up to the same time, net profit today, what needs attention (each line leads to where it is solved), tables open, cash that should be in the drawers, best and slowest sellers of food and drinks apart.
- Reports by day, hour, weekday, dish, menu section, order type, staff, table, payment method, VAT and charges; cancellations, discounts, refunds; profit per dish and per order type; branches side by side. One filter bar, comparison with a week, month, year or the Ramadan before. Excel, CSV and print.
- Alerts with a rule, a figure and a person: many cancellations, cancelled after the bill, bill printed again and again, drawer short, late orders, sold below cost, supplier price rise, low stock, screen offline, venue server offline.
- A summary written at closing time, and a seven-day sales forecast that says how far off it was last week.
- English and Arabic.

## 3. Proof

Run on `8ac26a7`:

```
pnpm lint        Checked 1032 files in 839ms. No fixes applied.
pnpm typecheck   tsc -p packages/core && ... && tsc -p .          (no errors)
pnpm db:types    Wrote apps/api/src/platform/db-types.ts          (git status: no diff)
npx vitest run   Test Files  90 passed (90)
                      Tests  857 passed (857)
pnpm build       ✓ built in 1.14s
pnpm e2e         81 passed (5.6m)
```

CI runs only on `main` and on pull requests, so this branch has no check runs. Its other two steps were run here on the same code:

```
pnpm audit --prod --audit-level high   2 vulnerabilities found: 1 low, 1 moderate (none high, no dependency added)
bash deploy/test.sh mubinflow:test     ok: updated, and the data is still there / All good
```

- **Ties to the books:** `apps/api/test/till-to-reports.test.ts` compares the reports with the ledger (sales, card money, ingredient cost) and with the VAT return, to the fils. On the seeded demo (1,616 invoices) sales were 37,438,360 fils in tax and in insights, and ingredient cost 6,045,668 fils in the ledger and in insights.
- **Two servers:** an evening sold with the line cut gives the same reports in the cloud, and each alert once.
- **Speed**, `MF_SCALE_LINES=1000000 npx vitest run apps/api/src/modules/insights/scale.test.ts`, on this container:

| Read | Time |
| --- | --- |
| Home page | 905 ms |
| Forecast | 84 ms |
| Any report over one month, with the year before | 17 to 388 ms |
| Days, dishes, profit per dish, methods over two years | 79 to 593 ms |
| List of every discounted bill over two years (all rows) | 2,400 ms |

  CI runs the same test with 100,000 lines. The figures were inserted straight into the tables: filling or rebuilding them at that size was not timed.
- **Screens** were looked at with `pnpm shots` on the demo, desktop and phone, both languages.

## 4. Not done

| Item | Why |
| --- | --- |
| Alerts and the daily summary by WhatsApp or email | In the app only. Inbox offers no way to send an approved template to staff, and there is no email sender |
| Comparison with public holidays (checklist 7.21.7) | Not in the brief. Week, month, year and Ramadan are there; the forecast does use holidays |
| Custom report builder, scheduled reports, questions in plain words, suggested actions (7.21.8, .10, .11) | Not started |
| PDF files | Print to PDF from the browser. The printed page has at most 500 rows; Excel and CSV have all |
| Card fees and app commission taken from real payouts | They are two rates the owner enters, zero until then |
| Cash-flow view (request 17) | The ledger's page already exists and was not changed |

Also good to know: "a month before" means the same dates, not the same weekdays. A till is noticed as offline only while orders are open and after it has loaded the new screens. The home page shows open tables and drawers when one branch is chosen. Nothing here talks to an outside service.

## 5. Changes outside the module

**Contracts** (all additive)
- `ordering.line_voided`: optional `byName`, `name`, `nameAr`, `afterBill`.
- New events `ordering.bill_printed`, `ordering.discount_given`, `ordering.discount_removed`.
- `CreditNoteDocument`: optional `issuedByName`.

**Code of other modules**
- ordering: emits the events above (`checks.ts`, `discounts.ts`, `lines.ts`).
- tax: the credit note event carries who issued it (`credit-note.ts`).

**New exports**
- tax: `documentsFor(ctx, { invoiceIds?, invoiceLineIds?, creditNoteIds?, creditNoteLineIds?, days? }): Promise<TaxDocuments>`
- stock: `saleCostsFor(ctx, { saleLineRowIds?, voidRowIds?, days? }): Promise<{ costs, returns }>`
- payments: `billRefundsFor(ctx, { ids?, days? }): Promise<BillRefund[]>`, `openDrawers(ctx): Promise<{ name, person, expectedFils }[]>`
- ordering: `openOrders(ctx): Promise<{ tables, orders, openFils }>`, `lateTickets(ctx, graceMinutes): Promise<{ id, dueBy }[]>`
- identity: `connectedScreens(ctx): Promise<{ id, branchId, name }[]>`
- sync: `venuesSeen(ctx): Promise<{ branchId, name, lastSeenAt }[]>`
- ledger: `profitNowFigures(ctx, { from, to, branchId?, brandId? }): Promise<Figures>`
- insights: `summarise(ctx, day)`

**Screens and demo**
- `pages/console/home` now shows the dashboard under the greeting, for people with `insights.view`.
- `app/layouts/pos-layout.tsx` mounts a heartbeat, so a silent till or kitchen screen can be noticed.
- `demo/reports.ts` enters the two rates and writes a week of summaries.

Migrations: `2400_insights_facts.sql`, `2401_insights_alerts.sql`.

## 6. For the lead

1. **A fault in ordering and stock, reproduced, not fixed by me.** Cancelling part of a sent line before it is made returns nothing to stock. Sell 3 pizzas of 100 g flour, cancel 1 with `made: false`: stock stays at -300 g instead of -200 g. `splitOff` gives the cancelled part a new line id, and `stock.onLineVoided` finds no `stock.sale_line` for it. The books stay consistent with stock, so no report shows it.
2. `claude/ordering-faults` also changes ordering: expect small conflicts around the new `ctx.emit` calls, and keep them.
3. After installing on data that already has sales, run "Work the figures out again" (Settings, Alerts), three months at a time.
4. `docs/CHECKLIST.md` rows 7.21.1 to 7.21.9 can be updated after the merge.
