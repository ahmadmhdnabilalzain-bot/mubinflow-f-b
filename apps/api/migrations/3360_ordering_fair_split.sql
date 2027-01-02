-- A fair split of one bill: who is at the table and who had what. Nothing on the bill moves: each person pays a
-- part of it.
create table ordering.fair_split (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null references ordering.guest_check (id),
  plan jsonb not null,
  unique (branch_id, check_id)
);
select platform.register_table('ordering.fair_split', 'up');

-- Whose share a payment is, written before the money is taken. Who has paid is read from the check's payments.
create table ordering.fair_payment (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null references ordering.guest_check (id),
  payment_id uuid not null,
  person_id uuid not null,
  unique (branch_id, payment_id)
);
select platform.register_table('ordering.fair_payment', 'up');
create index on ordering.fair_payment (check_id);
