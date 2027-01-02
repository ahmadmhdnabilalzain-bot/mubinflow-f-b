-- What was decided at the till about a deposit held for an order: whether the bill may use it, and what happens to
-- the money the bill does not use. The last row for an order and a deposit counts.
create table payments.deposit_answer (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  deposit_id uuid not null,
  use_on_bill boolean not null,
  choice text not null check (choice in ('keep', 'give_back')),
  reason text not null,
  by_name text,
  at timestamptz not null
);
create index on payments.deposit_answer (company_id, deposit_id);
select platform.register_table('payments.deposit_answer', 'up', true);
