-- When each dish was off sale, so that what it would have sold can be told. Written from the sold-out events.
create table insights.outage (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  menu_item_id uuid not null,
  from_at timestamptz not null,
  -- Empty while the dish is still off sale.
  to_at timestamptz
);
select platform.register_table('insights.outage', 'up');
create index on insights.outage (company_id, branch_id, from_at);
