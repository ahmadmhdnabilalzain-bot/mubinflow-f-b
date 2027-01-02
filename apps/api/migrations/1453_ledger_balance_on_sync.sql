-- Rows from another server were checked there. Whether a row comes from there has to be decided when it is written: the
-- check itself runs when the transaction commits, and by then the mark app.sync_apply is gone. It then refused an entry
-- whose lines were still on their way, and with it everything after it, for good.
drop trigger balanced on ledger.entry;
drop trigger balanced on ledger.line;
create constraint trigger balanced after insert on ledger.entry deferrable initially deferred
  for each row when (coalesce(current_setting('app.sync_apply', true), '') <> 'on') execute function ledger.check_entry();
create constraint trigger balanced after insert on ledger.line deferrable initially deferred
  for each row when (coalesce(current_setting('app.sync_apply', true), '') <> 'on') execute function ledger.check_entry();
