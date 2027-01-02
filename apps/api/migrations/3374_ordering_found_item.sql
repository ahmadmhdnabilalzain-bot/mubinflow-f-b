-- Lost and found: what a guest left behind (docs/EXTRAS.md, E54). Who sat there is read from the orders, not kept here.
create table ordering.found_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  what text not null,
  found_at timestamptz not null,
  business_day date not null,
  found_by text not null,
  table_id uuid,
  place text,
  photo_file_id uuid,
  status text not null default 'kept' check (status in ('kept', 'returned', 'disposed')),
  asked_at timestamptz,
  asked_by text,
  asked_order_id uuid,
  note text,
  closed_at timestamptz,
  closed_by text
);
select platform.register_table('ordering.found_item', 'up');
create index on ordering.found_item (company_id, branch_id, status, found_at);
