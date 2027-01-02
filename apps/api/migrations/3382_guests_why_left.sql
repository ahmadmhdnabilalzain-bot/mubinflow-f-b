-- One question to a regular who stopped coming, and the answers counted. It belongs to the silence (the slip).
alter table guests.slip
  add column asked_at timestamptz,
  add column question_hash text,
  add column why text check (why in ('price', 'food', 'service', 'waiting', 'moved', 'elsewhere', 'busy', 'other')),
  add column why_comment text,
  add column why_at timestamptz,
  -- Who wrote it down. Null: the guest answered themselves.
  add column why_by text;
create index on guests.slip (question_hash) where question_hash is not null;
