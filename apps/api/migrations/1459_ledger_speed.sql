-- What every account moved in each month, so that balances do not add up every line ever written: after two years of
-- a busy venue that is more than a million of them. Worked out from the lines by a trigger, never written otherwise.
create table ledger.month_total (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null,
  -- As on the line: which branch the amount counts for, if any.
  for_branch_id uuid,
  -- The first day of the month.
  month date not null,
  debit_fils bigint not null,
  credit_fils bigint not null
);
select platform.register_table('ledger.month_total', 'none');
create index on ledger.month_total (company_id, month);

create function ledger.add_to_month() returns trigger language plpgsql as $$
declare
  first_day date := date_trunc('month', new.date)::date;
begin
  -- One writer of totals at a time in a company. Taken when the transaction commits and held for an instant: two
  -- entries that name the same accounts in another order would otherwise wait for each other for ever.
  perform pg_advisory_xact_lock(hashtextextended('ledger.month_total:' || new.company_id::text, 0));
  insert into ledger.month_total (id, company_id, account_id, for_branch_id, month, debit_fils, credit_fils)
  values (platform.stable_id('month_total', new.account_id::text, coalesce(new.for_branch_id::text, ''), first_day::text),
          new.company_id, new.account_id, new.for_branch_id, first_day, new.debit_fils, new.credit_fils)
  -- On the id, which comes from the same three columns: two inserts at the same instant then wait for each other.
  on conflict (id) do update
    set debit_fils = month_total.debit_fils + excluded.debit_fils,
        credit_fils = month_total.credit_fils + excluded.credit_fils;
  return null;
end $$;
-- Deferred to the commit. Whoever reads totals after writing lines in one transaction asks for them first.
create constraint trigger add_to_month after insert on ledger.line deferrable initially deferred
  for each row execute function ledger.add_to_month();

-- Works the totals out again from the lines: for the lines that were there before, and for whoever repairs or loads data.
create function ledger.recount_months() returns void language sql as $$
  delete from ledger.month_total;
  insert into ledger.month_total (id, company_id, account_id, for_branch_id, month, debit_fils, credit_fils)
  select platform.stable_id('month_total', account_id::text, coalesce(for_branch_id::text, ''),
                            date_trunc('month', date)::date::text),
         company_id, account_id, for_branch_id, date_trunc('month', date)::date, sum(debit_fils), sum(credit_fils)
    from ledger.line
   group by company_id, account_id, for_branch_id, date_trunc('month', date)::date;
$$;
-- The row policies apply to the migration too, which has no company of its own.
select set_config('app.system', 'on', true);
select ledger.recount_months();
select set_config('app.system', '', true);

-- Costs that cover a month, such as wages, are looked for by the month they cover.
create index entry_spread on ledger.entry (company_id, spread_from) where spread_from is not null;
