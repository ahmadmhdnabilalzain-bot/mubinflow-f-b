-- Payroll, advances and the sales each person made.
-- Money for staff is decided in the cloud and never copied to venue servers: 'up' tables with no branch_id column.
create table people.payroll (
  id uuid primary key,
  company_id uuid not null,
  month text not null,
  status text not null check (status in ('draft', 'approved', 'paid')),
  due_on date not null,
  paid_on date,
  approved_at timestamptz,
  approved_by uuid,
  gross_fils bigint not null default 0,
  deductions_fils bigint not null default 0,
  net_fils bigint not null default 0,
  gratuity_fils bigint not null default 0,
  employer_pension_fils bigint not null default 0,
  warnings jsonb not null default '[]',
  unique (company_id, month)
);
select platform.register_table('people.payroll', 'up');

create table people.payroll_line (
  id uuid primary key,
  company_id uuid not null,
  payroll_id uuid not null references people.payroll (id),
  staff_id uuid not null references people.staff (id),
  -- Never call this branch_id: a row with one is copied to that branch's computer.
  cost_branch_id uuid,
  earnings jsonb not null,
  deductions jsonb not null,
  gross_fils bigint not null,
  deductions_fils bigint not null,
  net_fils bigint not null check (net_fils >= 0),
  -- End-of-service provision held for this person after this month.
  provision_fils bigint not null,
  -- Overtime, premiums and unpaid time as first worked out, to correct them next month if they change.
  variable_fils bigint not null,
  -- Minutes worked as known then. What arrives later is shown in a later month.
  worked_minutes integer not null,
  -- [{month, amountFils, minutes}] put right here for earlier approved months.
  corrections jsonb not null default '[]',
  -- [{id, amountFils}] taken back from advances, booked when the payroll is approved.
  advance_taken jsonb not null default '[]',
  unique (payroll_id, staff_id)
);
select platform.register_table('people.payroll_line', 'up');

-- An approved payroll is locked. Mistakes are corrected in the next month.
create function people.refuse_locked_payroll() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sync_apply', true), '') <> 'on' and exists (
    select 1 from people.payroll p
    where p.id = (case when tg_op = 'DELETE' then old.payroll_id else new.payroll_id end)
      and p.status <> 'draft') then
    raise exception 'This payroll is locked' using errcode = 'integrity_constraint_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger aa_locked before insert or update or delete on people.payroll_line
  for each row execute function people.refuse_locked_payroll();

create table people.adjustment (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  month text not null,
  kind text not null,
  amount_fils bigint not null check (amount_fils > 0),
  note text not null
);
select platform.register_table('people.adjustment', 'up');
create index on people.adjustment (company_id, month);

create table people.advance (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  amount_fils bigint not null check (amount_fils > 0),
  paid_on date not null,
  months integer not null
);
select platform.register_table('people.advance', 'up', true);

-- What was taken back from an advance in an approved month.
create table people.advance_repayment (
  id uuid primary key,
  company_id uuid not null,
  advance_id uuid not null references people.advance (id),
  payroll_id uuid not null,
  amount_fils bigint not null check (amount_fils > 0),
  unique (advance_id, payroll_id)
);
select platform.register_table('people.advance_repayment', 'up', true);

-- One row per invoice and per credit note, from the tax events. Staff id here is the person who signs in.
create table people.sale (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  source_id uuid not null,
  invoice_id uuid not null,
  user_id uuid,
  business_day date not null,
  net_fils bigint not null,
  service_charge_fils bigint not null,
  tip_fils bigint not null,
  unique (company_id, branch_id, source_id)
);
select platform.register_table('people.sale', 'up', true);
create index on people.sale (company_id, branch_id, business_day);
create index on people.sale (company_id, invoice_id);
