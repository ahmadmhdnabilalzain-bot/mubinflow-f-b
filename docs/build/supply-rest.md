# Stock and suppliers: what is still open (modules `stock` 1302-1349, `purchasing` 1351-1399)

Checklist 7.14 to 7.16, "Open" in `docs/modules/stock.md` and `purchasing.md`.

- Send a supplier order by email or WhatsApp with one tap, and see whether it arrived. Use an interface for sending; the inbox package
  (`claude/stage-3`) brings WhatsApp.
- Read a supplier's bill from a photo or PDF: interface with a built-in test reader and a real one through the Claude API (load the
  `claude-api` skill first; key from the settings, off without one). What it read is a draft beside the picture; a person confirms. Lines are
  joined to known ingredients, and it learns from corrections. Totals that do not add up are shown, never forced.
- Delivery without batch code or date: ask for it where a recall needs it, without slowing down the store keeper.
- Same recipe or ingredient changed on both servers: tell the owner, let them choose, join two equal ingredients into one.
- Equipment on a supplier bill becomes an asset that is written off: event to the ledger, agreed in its contract.
- Transfers: refusing goods with pictures and a browser journey.
- Low stock: an alert at the moment an ingredient falls below its level, one message when several fall together. Besides that one list each morning of everything still to order.
- The average cost when a bill arrives before its delivery: find the exact rule, prove it with the examples in the module's tests.
