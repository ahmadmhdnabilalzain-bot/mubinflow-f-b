-- Each bottle sold as bottle service, from the bar to the table: who took it and who put it down.
create table nightlife.bottle_run (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  order_id uuid not null,
  line_id uuid not null,
  item_name text not null,
  item_name_ar text,
  state text not null default 'waiting' check (state in ('waiting', 'taken', 'delivered')),
  made_at timestamptz not null,
  taken_at timestamptz,
  taken_by_name text,
  delivered_at timestamptz,
  delivered_by_name text
);
select platform.register_table('nightlife.bottle_run', 'up');
create unique index on nightlife.bottle_run (company_id, line_id);
create index on nightlife.bottle_run (company_id, branch_id, business_date);
