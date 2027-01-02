-- Goods given free with a delivery, and goods left with us that stay the supplier's until they are used.
alter table purchasing.receipt_line add column free_packs bigint not null default 0 check (free_packs >= 0);
alter table purchasing.receipt_line add column consigned boolean not null default false;
alter table purchasing.bill_line add column free_qty bigint check (free_qty >= 0);
alter table purchasing.bill_line add column consigned boolean not null default false;

-- Goods of theirs given back unused. Nothing is paid either way.
create table purchasing.consignment_return (
  id uuid primary key,
  company_id uuid not null,
  created_at timestamptz not null,
  branch_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  ingredient_id uuid not null,
  qty bigint not null check (qty > 0),
  returned_by_name text
);
select platform.register_table('purchasing.consignment_return', 'up', true);

-- A share of what was bought that a supplier agreed to give back.
create table purchasing.rebate (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  rate_bp integer not null check (rate_bp > 0 and rate_bp <= 10000),
  from_date date not null,
  to_date date,
  -- Nothing is earned until this much was bought.
  min_purchases_fils bigint not null default 0,
  note text
);
select platform.register_table('purchasing.rebate', 'up');

create table purchasing.rebate_received (
  id uuid primary key,
  company_id uuid not null,
  rebate_id uuid not null references purchasing.rebate (id),
  date date not null,
  net_fils bigint not null check (net_fils > 0),
  vat_fils bigint not null default 0 check (vat_fils >= 0),
  how text not null check (how in ('credit_note', 'money')),
  reference text
);
select platform.register_table('purchasing.rebate_received', 'up', true);
