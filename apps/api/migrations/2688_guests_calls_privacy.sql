-- Marketing calls made to a guest, to keep to once a day and twice a week after no answer (Cabinet Resolution 56/2024).
create table guests.call_attempt (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  at timestamptz not null,
  -- Empty until somebody says how it went, and counted as unanswered until then.
  answered boolean,
  made_by text
);
select platform.register_table('guests.call_attempt', 'both');
create index on guests.call_attempt (company_id, guest_id, at);

-- The record of processing and the breach log (Federal Decree-Law 45/2021). Company work, kept in the cloud.
create table guests.processing_activity (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  purpose text not null,
  data_kept text not null,
  kept_for text not null,
  shared_with text not null default '',
  removed_at timestamptz
);
select platform.register_table('guests.processing_activity', 'up');

create table guests.breach (
  id uuid primary key,
  company_id uuid not null,
  found_on date not null,
  what text not null,
  data_affected text not null,
  people_affected integer check (people_affected >= 0),
  actions text not null default '',
  authority_told_on date,
  people_told_on date
);
select platform.register_table('guests.breach', 'up');
