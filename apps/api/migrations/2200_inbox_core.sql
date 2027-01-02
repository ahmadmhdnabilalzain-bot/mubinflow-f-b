-- Inbox: calls, WhatsApp and text messages of a branch, one thread per phone number.
create schema inbox;

create table inbox.thread (
  -- Made from company, branch and number, so the cloud and a venue server open the same thread.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- International form, such as +971501234567.
  phone text not null,
  name text,
  guest_id uuid,
  assignee_id uuid,
  assignee_name text,
  -- Done until something new comes in. Kept as times, so a message arriving on the other server reopens it by itself.
  done_at timestamptz,
  snoozed_until timestamptz,
  snoozed_at timestamptz,
  read_at timestamptz,
  -- The automatic booking did not understand and handed over.
  needs_person_at timestamptz
);
select platform.register_table('inbox.thread', 'both');
create index on inbox.thread (company_id, branch_id);
create index on inbox.thread (company_id, phone);
create index on inbox.thread (company_id, guest_id) where guest_id is not null;

create table inbox.message (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  thread_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'call', 'note')),
  direction text not null check (direction in ('in', 'out', 'note')),
  kind text not null,
  body text not null default '',
  -- The real text when the body may not be kept readable, such as a sign-in code.
  sealed_body text,
  at timestamptz not null,
  status text not null,
  problem text,
  sent_by text,
  -- When a queued message stops making sense, such as "your table is ready" an hour later.
  expires_at timestamptz,
  -- Values for the approved WhatsApp template, and buttons.
  extra jsonb not null default '{}',
  marketing boolean not null default false,
  campaign_message_id uuid,
  -- When a sender took it, so that one nobody reported back on is not left hanging.
  claimed_at timestamptz,
  provider_id text,
  media_ref text,
  file_id uuid,
  file_mime text,
  line_id uuid,
  call_ref text,
  ended_at timestamptz,
  duration_seconds integer,
  recording_url text
);
select platform.register_table('inbox.message', 'both');
create index on inbox.message (thread_id, at);
create index on inbox.message (company_id, branch_id, at desc);
create index on inbox.message (company_id, status, at) where status in ('queued', 'sending', 'ringing');
create index on inbox.message (company_id, provider_id) where provider_id is not null;
create index on inbox.message (company_id, media_ref) where media_ref is not null and file_id is null;

-- Bookings as the reservations module announced them, by number, for the call window.
create table inbox.booking (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  phone text,
  guest_id uuid,
  name text not null,
  at timestamptz not null,
  party_size integer not null,
  status text not null check (status in ('booked', 'arrived', 'cancelled', 'no_show'))
);
select platform.register_table('inbox.booking', 'both');
create index on inbox.booking (company_id, branch_id, phone);
create index on inbox.booking (company_id, guest_id);

-- What a known guest had on past visits. The id is the invoice.
create table inbox.visit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  guest_id uuid not null,
  at timestamptz not null,
  items jsonb not null
);
select platform.register_table('inbox.visit', 'both', false);
create index on inbox.visit (company_id, guest_id, at desc);

-- Own wording of the texts the system sends.
create table inbox.message_text (
  id uuid primary key,
  company_id uuid not null,
  kind text not null,
  body_en text not null,
  body_ar text not null,
  whatsapp_template text not null default '',
  enabled boolean not null default true,
  unique (company_id, kind)
);
select platform.register_table('inbox.message_text', 'both');

create table inbox.quick_reply (
  id uuid primary key,
  company_id uuid not null,
  title text not null,
  title_ar text not null default '',
  body_en text not null,
  body_ar text not null
);
select platform.register_table('inbox.quick_reply', 'both');

create table inbox.do_not_call (
  -- Made from company and number.
  id uuid primary key,
  company_id uuid not null,
  number text not null,
  source text not null check (source in ('asked', 'list', 'staff')),
  added_at timestamptz not null,
  unique (company_id, number)
);
select platform.register_table('inbox.do_not_call', 'both');

-- A phone system that reports calls. The secret is sealed with the company's key, which every server of it has.
create table inbox.phone_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  system text not null check (system in ('generic', '3cx', 'yeastar')),
  sealed_secret text not null,
  last_heard_at timestamptz
);
select platform.register_table('inbox.phone_line', 'both');

-- WhatsApp and SMS credentials. Kept in the cloud, which does the sending: no column called branch_id, so no venue
-- computer receives them.
create table inbox.account (
  id uuid primary key,
  company_id uuid not null,
  for_branch_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'sms')),
  provider text not null check (provider in ('meta', 'http', 'test')),
  phone_number_id text not null default '',
  url text not null default '',
  sender_id text not null default '',
  sealed_access_token text,
  sealed_app_secret text,
  verify_token text not null,
  unique (company_id, for_branch_id, channel)
);
select platform.register_table('inbox.account', 'up');
create index on inbox.account (phone_number_id);

-- Where the automatic booking of one conversation stands. Only the server that receives the messages uses it.
create table inbox.chat (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  step text not null,
  data jsonb not null,
  expires_at timestamptz not null
);
select platform.register_table('inbox.chat', 'none');

-- Takeaway and delivery orders waiting to be ready, so that "your order is ready" is said once, and only when all is.
create table inbox.order_wait (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  guest_id uuid not null,
  sent uuid[] not null default '{}',
  ready uuid[] not null default '{}',
  told boolean not null default false
);
select platform.register_table('inbox.order_wait', 'none');
