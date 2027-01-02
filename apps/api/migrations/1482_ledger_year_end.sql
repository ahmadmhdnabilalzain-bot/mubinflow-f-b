-- The closing of a financial year, its undoing and its filing. Only added: where a year stands is its last step.
create table ledger.year_step (
  id uuid primary key,
  company_id uuid not null,
  year_end date not null,
  step_no integer not null,
  step text not null check (step in ('closed', 'reopened', 'filed')),
  -- The closing of the books the year made, which reopening lifts again.
  lock_id uuid,
  made_at timestamptz not null,
  made_by uuid
);
select platform.register_table('ledger.year_step', 'both', true);
create index on ledger.year_step (company_id, year_end);

-- A lock lifted by reopening its year no longer holds. An auditor's correction of a closed year passes, and says so.
create or replace function ledger.refuse_closed() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sync_apply', true), '') <> 'on'
     and coalesce(current_setting('app.closed_year_adjust', true), '') <> 'on'
     and exists (
       select 1 from ledger.period_lock l
        where l.company_id = new.company_id and l.through >= new.date
          and not exists (select 1 from ledger.year_step y where y.lock_id = l.id and y.step = 'reopened')
     ) then
    raise exception 'The books are closed for %', new.date using errcode = 'check_violation';
  end if;
  return new;
end $$;
