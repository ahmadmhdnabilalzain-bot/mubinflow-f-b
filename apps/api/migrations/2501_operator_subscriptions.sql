-- Plans, subscriptions and what the seller charges.

-- Prices per branch and month, before VAT. A subscription keeps the price agreed when it was chosen.
create table operator.plan (
  code text primary key,
  kind text not null check (kind in ('plan', 'addon')),
  monthly_fils bigint not null check (monthly_fils >= 0),
  -- For a whole year paid in advance.
  yearly_fils bigint not null check (yearly_fils >= 0),
  sort integer not null
);
alter table operator.plan enable row level security;
alter table operator.plan force row level security;
-- Companies see the price list; only the seller changes it.
create policy read_all on operator.plan for select using (true);
create policy system_only on operator.plan using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, update on operator.plan to mubinflow_app;
insert into operator.plan (code, kind, monthly_fils, yearly_fils, sort) values
  ('start', 'plan', 19900, 199000, 1),
  ('restaurant', 'plan', 44900, 449000, 2),
  ('complete', 'plan', 89900, 899000, 3),
  ('nightlife', 'addon', 49900, 499000, 4),
  ('delivery', 'addon', 14900, 149000, 5);

-- The seller's own business: which company its invoices are written by, and how customers reach support.
create table operator.business (
  singleton boolean primary key default true check (singleton),
  seller_company_id uuid,
  seller_branch_id uuid,
  -- True once the seller has a console account: from then on new companies start on a trial. An installation nobody
  -- sells, such as a single restaurant's own server, never limits anything.
  selling boolean not null default false,
  trial_days integer not null default 30 check (trial_days between 1 and 90),
  -- Share of the price charged while a customer pauses for the season.
  pause_percent integer not null default 25 check (pause_percent between 0 and 100),
  support_phone text,
  support_email text,
  support_hours text
);
alter table operator.business enable row level security;
alter table operator.business force row level security;
create policy read_all on operator.business for select using (true);
create policy system_only on operator.business using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, update on operator.business to mubinflow_app;
insert into operator.business default values;

-- One subscription per customer. A company without one is not sold to by this installation, and has everything.
create table operator.subscription (
  id uuid primary key,
  company_id uuid not null unique,
  status text not null check (status in ('trial', 'active')),
  plan text references operator.plan (code),
  addons text[] not null default '{}',
  period text not null default 'month' check (period in ('month', 'year')),
  -- What was agreed per branch: [{code, fils}] for the period above.
  price jsonb not null default '[]',
  trial_ends_on date,
  -- The first day not yet charged.
  billed_through date,
  suspend_from date,
  suspend_reason text,
  paused_from date,
  paused_until date
);
select platform.register_table('operator.subscription', 'none');

-- Pauses taken, to keep them within a season a year.
create table operator.pause (
  id uuid primary key,
  company_id uuid not null,
  from_date date not null,
  until_date date not null
);
select platform.register_table('operator.pause', 'none');

-- What a customer is charged. The legal invoice is written by the seller's own company.
create table operator.charge (
  id uuid primary key,
  company_id uuid not null,
  period_start date not null,
  period_end date not null,
  issued_on date not null,
  due_on date not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  invoice_id uuid not null,
  invoice_number text not null,
  paid_on date,
  paid_method text,
  paid_reference text,
  cancelled_at timestamptz,
  cancel_reason text,
  credit_note_number text
);
select platform.register_table('operator.charge', 'none');
create unique index on operator.charge (company_id, period_start) where cancelled_at is null;

-- What a venue's own server reports about its nightly backup. It travels to the cloud with everything else.
create table operator.backup_report (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  at timestamptz not null,
  ok boolean not null,
  detail text
);
select platform.register_table('operator.backup_report', 'up', true);
create index on operator.backup_report (company_id, branch_id, at desc);
