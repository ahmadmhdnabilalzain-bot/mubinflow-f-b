-- Which tables were told that the bar is about to close, and by whom.
create table nightlife.last_call_told (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  order_id uuid not null,
  told_at timestamptz not null,
  told_by_name text not null
);
select platform.register_table('nightlife.last_call_told', 'up');
create unique index on nightlife.last_call_told (company_id, branch_id, business_date, order_id);
