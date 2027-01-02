-- Offers shown by the venue's installed app: a way of marketing like the others, asked for by the guest on their own
-- phone.
alter table guests.consent drop constraint consent_channel_check,
  add constraint consent_channel_check check (channel in ('sms', 'whatsapp', 'email', 'call', 'app'));
alter table guests.campaign drop constraint campaign_channel_check,
  add constraint campaign_channel_check check (channel in ('sms', 'whatsapp', 'email', 'app'));

-- The phones that asked for them. The push address lets anybody holding it write to the phone, so it is sealed with
-- the company key: a phone can be signed up at a venue server and written to from the cloud.
create table guests.app_subscription (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  endpoint_hash text not null,
  push_sealed text not null,
  language text not null check (language in ('en', 'ar')),
  created_at timestamptz not null
);
select platform.register_table('guests.app_subscription', 'both');
create index on guests.app_subscription (company_id, guest_id);
create index on guests.app_subscription (company_id, endpoint_hash);
