-- Signed changes of booking partners that were already taken, kept while their signature still counts.
create table reservations.channel_call (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  channel_id uuid not null,
  signature_hash text not null,
  expires_at timestamptz not null,
  unique (channel_id, signature_hash)
);
select platform.register_table('reservations.channel_call', 'none');
create index on reservations.channel_call (channel_id, expires_at);
