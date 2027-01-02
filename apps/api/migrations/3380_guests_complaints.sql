-- A complaint followed to the end: one person in charge, a deadline, what it cost, and one question to the guest
-- afterwards. The complaint is the feedback row itself, so it is written down once and counted once.
alter table guests.feedback
  add column in_charge_id uuid,
  add column in_charge_name text,
  add column due_at timestamptz,
  -- What it cost besides the credit offered (offer_fils): food given away, a taxi, flowers.
  add column cost_fils bigint check (cost_fils >= 0),
  -- The guest said yes to one message asking whether it was put right.
  add column ask_ok boolean not null default false,
  add column ask_at timestamptz,
  add column asked_at timestamptz,
  add column question_hash text,
  add column answer text check (answer in ('yes', 'no')),
  add column answer_comment text,
  add column answered_at timestamptz;

create index on guests.feedback (question_hash) where question_hash is not null;
create index on guests.feedback (company_id, branch_id, due_at) where handled_at is null and due_at is not null;
