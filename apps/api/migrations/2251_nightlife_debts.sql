-- What a guest who left without paying still owes. The bill was invoiced in full; this follows the debt until it is
-- paid or written off.
create table nightlife.walk_out_debt (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  tab_id uuid not null,
  name text not null,
  supplied_on date not null,
  amount_fils bigint not null check (amount_fils > 0),
  vat_fils bigint not null check (vat_fils >= 0),
  state text not null default 'owed' check (state in ('owed', 'written_off', 'collected')),
  written_off_on date,
  -- When the guest was told what was written off, which VAT relief asks for.
  told_on date
);
select platform.register_table('nightlife.walk_out_debt', 'up');
create index on nightlife.walk_out_debt (company_id, branch_id, state);
create index on nightlife.walk_out_debt (company_id, tab_id);
