-- A result a person has taken in cannot be taken in a second time.
alter table platform.ai_job add column used_at timestamptz;
