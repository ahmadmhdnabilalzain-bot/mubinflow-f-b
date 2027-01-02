-- A day on the old till, not only its total: what it says was sold and how it was paid, so every difference with
-- this system can be shown. And which of its names is which dish here, said once by a person.
alter table setup.old_till_day add column items jsonb;
alter table setup.old_till_day add column cash_fils integer check (cash_fils >= 0);
alter table setup.old_till_day add column card_fils integer check (card_fils >= 0);

create table setup.old_till_name (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  old_name text not null,
  name text not null,
  unique (branch_id, old_name)
);
select platform.register_table('setup.old_till_name', 'up');
