-- Alerts that reach a person whose app is closed: their choices, their phones, and what is waiting to be sent.

create table platform.notice_preference (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  kind text not null,
  in_app boolean not null,
  push boolean not null,
  email boolean not null,
  whatsapp boolean not null,
  unique (company_id, user_id, kind)
);
select platform.register_table('platform.notice_preference', 'both');

create table platform.notice_quiet (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  -- UAE time of day. Both empty: never quiet.
  quiet_from text,
  quiet_to text,
  unique (company_id, user_id)
);
select platform.register_table('platform.notice_quiet', 'both');

-- A browser or installed app that takes Web Push. It was made with this server's key, so it stays on this server.
create table platform.push_subscription (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  unique (company_id, endpoint)
);
select platform.register_table('platform.push_subscription', 'none');

-- One message to one person by one way. Only the server that sends makes these, so nothing is sent twice.
create table platform.notice_delivery (
  id uuid primary key,
  company_id uuid not null,
  notification_id uuid not null,
  user_id uuid not null,
  channel text not null check (channel in ('push', 'email', 'whatsapp')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  not_before timestamptz not null,
  attempts integer not null default 0,
  problem text,
  claimed_at timestamptz,
  unique (company_id, notification_id, user_id, channel)
);
select platform.register_table('platform.notice_delivery', 'none');
create index on platform.notice_delivery (not_before) where status = 'queued';

-- The server's own key pair for Web Push (VAPID). Not a company's data, and never leaves this server.
create table platform.server_key (
  name text primary key,
  public_key text not null,
  sealed_private_key text not null,
  created_at timestamptz not null default now()
);
grant select, insert on platform.server_key to mubinflow_app;
-- No company's rows, so only the server itself, never a request on behalf of a company, may read it.
alter table platform.server_key enable row level security;
alter table platform.server_key force row level security;
create policy server_only on platform.server_key using ((select platform.is_system()))
  with check ((select platform.is_system()));

-- The email service of a company, for everything that goes by email. Kept in the cloud, which does the sending: no
-- column called branch_id, so no venue computer receives the token.
create table platform.mail_account (
  id uuid primary key,
  company_id uuid not null,
  provider text not null check (provider in ('http', 'test')),
  url text not null default '',
  from_address text not null default '',
  from_name text not null default '',
  sealed_token text,
  unique (company_id)
);
select platform.register_table('platform.mail_account', 'up');
