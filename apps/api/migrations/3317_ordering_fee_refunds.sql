-- A guest asks back a fee they were not shown before ordering. It is owed within seven working days.
create table ordering.fee_refund (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_ref text not null,
  guest_name text not null,
  contact text,
  what text not null,
  amount_fils integer not null check (amount_fils > 0),
  asked_on date not null,
  due_on date not null,
  state text not null check (state in ('open', 'refunded', 'declined')),
  settled_on date,
  -- How it was paid back, or why not.
  outcome text,
  logged_by text not null,
  logged_at timestamptz not null
);
select platform.register_table('ordering.fee_refund', 'up');
create index on ordering.fee_refund (company_id, branch_id, state, due_on);
