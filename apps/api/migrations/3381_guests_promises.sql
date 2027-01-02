-- The promise book: what somebody promised a guest, there at the next visit in every branch until it is kept.
-- No column is called branch_id, so that every venue server gets all of them.
create table guests.promise (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  what text not null,
  made_at timestamptz not null,
  made_by text not null,
  made_at_branch_id uuid not null,
  -- Null: it does not run out.
  valid_until date,
  -- The complaint it was made for.
  feedback_id uuid,
  state text not null default 'open' check (state in ('open', 'kept', 'withdrawn')),
  closed_at timestamptz,
  closed_by text,
  closed_at_branch_id uuid,
  closed_reason text
);
select platform.register_table('guests.promise', 'both');
create index on guests.promise (company_id, guest_id) where state = 'open';
create index on guests.promise (company_id, made_at desc);
