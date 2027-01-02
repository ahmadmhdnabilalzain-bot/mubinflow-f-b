-- The month end asks what was used and not billed yet. That it was asked and answered is kept here.
create table ledger.accrual_answer (
  id uuid primary key,
  company_id uuid not null,
  month text not null,
  fils bigint not null,
  answered_by uuid,
  answered_at timestamptz not null
);
create index accrual_answer_month on ledger.accrual_answer (company_id, month);
select platform.register_table('ledger.accrual_answer', 'none', true);
