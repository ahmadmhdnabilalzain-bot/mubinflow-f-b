-- Which changes were made in one transaction, so that they travel to the other server together.
-- Changes logged before this stay without it and travel one by one.
alter table platform.change_log add column txid xid8;
alter table platform.change_log alter column txid set default pg_current_xact_id();
create index on platform.change_log (company_id, txid, seq);
