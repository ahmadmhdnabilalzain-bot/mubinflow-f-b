-- A next month a guest pays from their own page.
create table payments.plan_renewal (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  subscription_id uuid not null,
  -- The end of the month it follows. Paid meanwhile another way, that has moved and the money goes back.
  after_day date not null,
  amount_fils integer not null check (amount_fils > 0),
  payment_id uuid,
  created_at timestamptz not null
);
select platform.register_table('payments.plan_renewal', 'both');
create index on payments.plan_renewal (company_id, subscription_id);
