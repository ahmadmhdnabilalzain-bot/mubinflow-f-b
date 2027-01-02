-- Reminders about the subscription that have been raised, so that each is sent once.
create table operator.reminder (
  id uuid primary key,
  company_id uuid not null,
  code text not null,
  on_date date not null,
  stage text not null check (stage in ('week', 'day'))
);
create unique index on operator.reminder (company_id, code, on_date, stage);
select platform.register_table('operator.reminder', 'none', true);
