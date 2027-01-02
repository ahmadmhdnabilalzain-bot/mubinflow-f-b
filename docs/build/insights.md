# dashboards, reports and alerts (module `insights`, migrations 2400-2449)

Starts from `claude/stage-3`.

Checklist 7.21, 7.17 (branch comparison). Requests 8, 10, 14, 17 in the plan.

- Home page of the owner, made for a phone: today against the same day last week, net profit today, what needs attention (each line
  leads to the place where it is solved), open tables now, cash in drawers, best and worst sellers.
- Reports: sales by hour, day, item, section, channel, staff, table, method, tax; best and worst sellers for food and drinks apart;
  voids, discounts, refunds; staff; profit per dish and per channel; branches side by side. Same filter bar everywhere, comparison
  with last week, month, year, and Ramadan to Ramadan. Excel, CSV and print for all.
- One source of numbers: facts filled from `tax.invoice_issued`, credit notes, `stock.sale_costed` and ordering's void events, filled
  again on `sync.rows_arrived`, and able to be rebuilt. A test proves that every report ties to the ledger and to the VAT return.
- Fast with two years of a busy venue (a million lines): measure and show it.
- Alerts with a rule, a person and a way (app, later WhatsApp through inbox): high voids, voids after the bill was printed, repeated
  reprints, cash short, late orders, low stock, price rise, dish sold below cost, device or venue server offline. Not ten times.
- Daily summary at closing time, in plain words, both languages.
- Forecast of sales by weekday and hour from history, with Ramadan and holidays, and how good it was last week.
- Charts follow the dataviz guidance: no pie with ten slices, readable in both directions, never colour alone.
