-- Groups of branches. Rows that two branches must see have no column called branch_id (docs/modules/sync.md).
create table segments.supply_item (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  unit text not null,
  transfer_price_fils integer not null check (transfer_price_fils >= 0),
  active boolean not null default true
);
select platform.register_table('segments.supply_item', 'both');

create table segments.internal_order (
  id uuid primary key,
  company_id uuid not null,
  from_branch_id uuid not null,
  kitchen_branch_id uuid not null,
  number integer not null,
  status text not null default 'requested' check (status in ('requested', 'sent', 'received', 'cancelled')),
  need_day date not null,
  note text,
  lines jsonb not null,
  requested_at timestamptz not null,
  requested_by text not null,
  received_at timestamptz
);
select platform.register_table('segments.internal_order', 'both');
create index on segments.internal_order (company_id, kitchen_branch_id, status, need_day);
create index on segments.internal_order (company_id, from_branch_id, status);

create table segments.franchise (
  id uuid primary key,
  company_id uuid not null,
  franchise_branch_id uuid not null,
  royalty_bp integer not null check (royalty_bp between 0 and 10000),
  marketing_bp integer not null check (marketing_bp between 0 and 10000),
  minimum_fils bigint not null default 0,
  lock_menu boolean not null default false,
  active boolean not null default true,
  unique (company_id, franchise_branch_id)
);
select platform.register_table('segments.franchise', 'both');

-- Net sales of franchise branches, one row for each invoice and credit note.
create table segments.franchise_sale (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  source_id uuid not null,
  day date not null,
  net_fils bigint not null,
  unique (company_id, source_id)
);
select platform.register_table('segments.franchise_sale', 'up', true);
create index on segments.franchise_sale (company_id, day);
