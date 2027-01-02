-- What the bank actually moved to each person for a month's wages (Ministerial Resolution 340/2026: 85% by the due date).
-- Only added. Like the rest of payroll it is kept in the cloud: 'up' and no branch_id column.
create table people.wage_transfer (
  id uuid primary key,
  company_id uuid not null,
  payroll_id uuid not null references people.payroll (id),
  staff_id uuid not null references people.staff (id),
  amount_fils bigint not null check (amount_fils > 0),
  paid_on date not null,
  recorded_by uuid
);
select platform.register_table('people.wage_transfer', 'up', true);
create index on people.wage_transfer (company_id, payroll_id);
