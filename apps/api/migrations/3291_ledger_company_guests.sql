-- The people of a company who may sign its bills, each with an optional limit for a calendar month.
create table ledger.account_person (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null,
  name text not null,
  -- The company's own name for the person, such as a staff number.
  reference text,
  monthly_limit_fils bigint check (monthly_limit_fils >= 0),
  active boolean not null default true
);
create index account_person_account on ledger.account_person (company_id, account_id);
select platform.register_table('ledger.account_person', 'both');

-- Who signed. Empty on accounts without named people.
alter table ledger.charge add column person_id uuid;
