-- What a menu looked like each time it was published, so that the owner sees what changed and can go back.
create table catalog.menu_version (
  id uuid primary key,
  company_id uuid not null,
  menu_id uuid not null,
  at timestamptz not null,
  by_name text not null,
  snapshot jsonb not null
);
select platform.register_table('catalog.menu_version', 'both', true);
create index on catalog.menu_version (company_id, menu_id, at desc);

-- A change to items that waits for its day.
create table catalog.planned_change (
  id uuid primary key,
  company_id uuid not null,
  on_date date not null,
  item_ids uuid[] not null check (cardinality(item_ids) > 0),
  changes jsonb not null,
  by_name text not null,
  status text not null default 'waiting' check (status in ('waiting', 'done', 'cancelled', 'failed')),
  -- Why it could not be applied, as an error code.
  problem text,
  applied_at timestamptz
);
select platform.register_table('catalog.planned_change', 'both');
create index on catalog.planned_change (company_id, on_date) where status = 'waiting';
