-- The shift handover: what the next shift must know, and who has read it. Both are only added.
create table people.handover (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- The business day it was written on, so that a note at 02:00 belongs to the evening before.
  day date not null,
  from_user_id uuid not null,
  from_name text not null,
  broke text,
  ran_out text,
  unhappy text,
  other text,
  at timestamptz not null
);
select platform.register_table('people.handover', 'both', true);
create index on people.handover (company_id, branch_id, at);

create table people.handover_signature (
  -- Made from handover and person, so that two taps are one signature.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  handover_id uuid not null references people.handover (id),
  user_id uuid not null,
  user_name text not null,
  at timestamptz not null,
  unique (company_id, branch_id, handover_id, user_id)
);
select platform.register_table('people.handover_signature', 'both', true);
