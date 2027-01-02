-- Food that was given up and is cooked after all. A cancellation it takes back no longer counts for its line.
create table stock.sale_restore (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  line_id uuid not null,
  part integer not null,
  event_id uuid not null,
  void_ids uuid[] not null,
  created_at timestamptz not null default now()
);
select platform.register_table('stock.sale_restore', 'up', true);
create unique index on stock.sale_restore (company_id, event_id, line_id, part);
create index on stock.sale_restore (company_id, line_id);
