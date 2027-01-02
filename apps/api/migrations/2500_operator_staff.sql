-- Operator: the business that sells the system. Its own people, apart from every company.
--
-- Tables of the seller belong to no company. Row-level security lets only code that works across companies
-- (withSystem) see them, so a request of a company can never reach them.
create schema operator;
grant usage on schema operator to mubinflow_app;

-- The console's people were kept with identity before the console existed.
alter table identity.operator_user set schema operator;
alter table operator.operator_user rename to staff;
alter table operator.staff
  add column role text not null default 'support' check (role in ('owner', 'sales', 'support')),
  -- The last two-step code used, so the same code cannot be used twice.
  add column totp_last_step bigint;
create unique index on operator.staff (lower(email));
alter table operator.staff enable row level security;
alter table operator.staff force row level security;
create policy system_only on operator.staff using ((select platform.is_system())) with check ((select platform.is_system()));

-- What the seller's people did. Only ever added to.
create table operator.log (
  id uuid primary key,
  at timestamptz not null,
  staff_id uuid,
  staff_name text not null,
  action text not null,
  -- The customer it was about. Not called company_id: this record is the seller's, not the customer's.
  about_company_id uuid,
  details jsonb not null default '{}'
);
alter table operator.log enable row level security;
alter table operator.log force row level security;
create policy system_only on operator.log using ((select platform.is_system())) with check ((select platform.is_system()));
create index on operator.log (about_company_id, at desc);
grant select, insert on operator.log to mubinflow_app;
