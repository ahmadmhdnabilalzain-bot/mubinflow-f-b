-- What the seller promises its customers, and what a reseller owes the seller.
alter table operator.business
  add column uptime_target_percent numeric(5, 2) check (uptime_target_percent between 90 and 100),
  add column support_urgent_hours integer check (support_urgent_hours between 1 and 720),
  add column support_normal_hours integer check (support_normal_hours between 1 and 720);
alter table operator.reseller
  add column support_urgent_hours integer check (support_urgent_hours between 1 and 720),
  add column support_normal_hours integer check (support_normal_hours between 1 and 720),
  -- The part of what it invoices, before VAT, that the reseller pays the seller. null: not agreed, nothing is owed.
  add column share_percent integer check (share_percent between 0 and 100);

-- Noted when the customer is invoiced, so that a new share never changes what was already owed.
alter table operator.charge
  add column reseller_id uuid references operator.reseller (id),
  add column reseller_share_fils bigint not null default 0;

create table operator.reseller_charge (
  id uuid primary key,
  reseller_id uuid not null references operator.reseller (id),
  issued_on date not null,
  due_on date not null,
  net_fils bigint not null check (net_fils > 0),
  total_fils bigint not null,
  invoice_id uuid not null,
  invoice_number text not null,
  paid_on date,
  paid_method text,
  paid_reference text,
  created_at timestamptz not null default now()
);
alter table operator.reseller_charge enable row level security;
alter table operator.reseller_charge force row level security;
create policy system_only on operator.reseller_charge
  using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert, update on operator.reseller_charge to mubinflow_app;
