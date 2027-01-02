# Insights

**Does:** the owner's home page, reports (sales, menu, profit, staff, money, branches) with Excel, CSV and print, alerts, a summary at closing time, and a sales forecast.

## Where the numbers come from

| Figure | Source | Table |
| --- | --- | --- |
| Sales, VAT, charges, discounts, refunds | `tax.invoice_issued`, `tax.credit_note_issued` | `sale`, `sale_line` |
| How it was paid | invoice payments, `payments.refunded` | `tender` |
| Ingredient cost | `stock.sale_costed`, `stock.value_changed` of kind `sale_reversed` | `cost`, then shared onto `sale_line` |
| Cancellations, bill prints, discount reasons, drawer counts | events of ordering and payments | `void`, `bill_print`, `discount`, `drawer_count` |

`apps/api/test/till-to-reports.test.ts` ties the reports to the ledger and the VAT return to the fils. Change a figure only with it in view.

## Decisions

- **The first three groups are copies.** They do not sync (`'none'`): each server works them out, from events where the sale was made and from the documents when `sync.rows_arrived`. `POST /insights/rebuild` (button under Settings, Alerts) works them out again, which also covers sales made before this module.
- **The last group is the record itself** (`'up'`): it is not rebuilt, and travels to the cloud.
- A cost and its sale arrive in either order. `settleCost` runs after both and shares a line's cost over the bills that sold it.
- A credit note carries no cost: the food was used. An invoice issued again to correct its buyer carries none either, and is neither a sale nor a refund.
- Profit per dish is net price minus ingredients (packaging is an ingredient), app commission and card fees. The two rates are the owner's own, zero until entered.
- Net profit of the business is the ledger's figure, so it is shown only in the cloud and to people with `ledger.view`.
- Alerts are raised only by the server where the thing happened. A second server raising the same one would clash on the notification's key.
- Forecast: the same weekday over up to eight weeks, newest weighted most. Ramadan days learn only from Ramadan days, holidays from holidays.

## Speed

A million sale lines over two years (`MF_SCALE_LINES=1000000`, `scale.test.ts`): home 0.9 s, every report of a month under 0.4 s, two years under 0.6 s, the list of all discounted bills 2.4 s.

## Open

- Alerts and summaries arrive in the app only. WhatsApp needs an approved message template and a way to send it from inbox; email has no sender.
- Comparison with public holidays is not offered in reports (the forecast knows them).
- No custom report builder, scheduled reports, questions in plain words or suggested actions.
- A dish's section in the section report is the one it is in today.
- A till is noticed as offline only if it has called since the screens were updated, and while orders are open.
