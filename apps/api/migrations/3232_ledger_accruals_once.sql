-- One answer per company, month and branch, so that a second sending books nothing. After an answer is taken back the
-- next one has the next turn. Rows from before this have no turn and are left as they are.
alter table ledger.accrual_answer
  add column branch_id uuid,
  add column turn integer;
create unique index accrual_answer_once on ledger.accrual_answer (company_id, month, branch_id, turn)
  nulls not distinct where turn is not null;

-- Which answers no longer count. The answers themselves are only ever added.
create table ledger.accrual_taken_back (
  id uuid primary key,
  company_id uuid not null,
  answer_id uuid not null references ledger.accrual_answer (id),
  unique (company_id, answer_id)
);
select platform.register_table('ledger.accrual_taken_back', 'none', true);
