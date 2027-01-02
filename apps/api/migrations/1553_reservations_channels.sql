-- Booking sites and search partners that book tables over a signed interface.
create table reservations.channel (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  kind text not null check (kind in ('practice', 'partner')),
  -- Signs the partner's calls. Sealed with the company key, so any server of the company can check them.
  secret_sealed text not null,
  enabled boolean not null default true
);
select platform.register_table('reservations.channel', 'both');
create index on reservations.channel (company_id, branch_id);

-- Which channel a booking came from, under the partner's own reference: the same one is never booked twice. The name is
-- copied, so that a booking still says where it came from after the channel is renamed.
alter table reservations.reservation
  add column channel_id uuid,
  add column channel_name text,
  add column channel_ref text;
create unique index on reservations.reservation (company_id, channel_id, channel_ref);
