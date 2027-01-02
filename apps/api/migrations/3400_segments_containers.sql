-- Trays, pots and other containers of a branch that go out with food and must come home.
create table segments.container (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  name_ar text,
  deposit_fils integer not null check (deposit_fils >= 0),
  owned integer not null check (owned > 0),
  archived boolean not null default false
);
select platform.register_table('segments.container', 'both');

create table segments.container_loan (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  container_id uuid not null references segments.container (id),
  qty integer not null check (qty > 0),
  holder_name text not null,
  holder_phone text,
  note text,
  out_at timestamptz not null,
  out_by_name text not null,
  due_on date,
  -- The deposit in payments, when one was taken.
  deposit_payment_id uuid
);
select platform.register_table('segments.container_loan', 'both', true);
create index on segments.container_loan (company_id, branch_id, container_id);

-- What came back, and what will not. Only added.
create table segments.container_return (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  loan_id uuid not null references segments.container_loan (id),
  back integer not null check (back >= 0),
  lost integer not null check (lost >= 0),
  at timestamptz not null,
  by_name text not null,
  check (back + lost > 0)
);
select platform.register_table('segments.container_return', 'both', true);
create index on segments.container_return (company_id, loan_id);
