-- What an accountant asks about a journal entry, and what the owner answers. Only ever added.
create table ledger.entry_question (
  id uuid primary key,
  company_id uuid not null,
  entry_id uuid not null references ledger.entry (id),
  question text not null,
  asked_by uuid,
  asked_at timestamptz not null
);
create index entry_question_entry on ledger.entry_question (company_id, entry_id);
select platform.register_table('ledger.entry_question', 'none', true);

create table ledger.entry_answer (
  id uuid primary key,
  company_id uuid not null,
  question_id uuid not null references ledger.entry_question (id),
  answer text not null,
  answered_by uuid,
  answered_at timestamptz not null
);
create index entry_answer_question on ledger.entry_answer (company_id, question_id);
select platform.register_table('ledger.entry_answer', 'none', true);
