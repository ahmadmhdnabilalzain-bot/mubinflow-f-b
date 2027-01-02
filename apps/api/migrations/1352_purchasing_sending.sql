-- Orders sent to suppliers by email or WhatsApp.
alter table purchasing.supplier add column order_language text not null default 'en' check (order_language in ('en', 'ar'));

-- The email service. Kept in the cloud, which does the sending: no column called branch_id, so no venue computer
-- receives the token.
create table purchasing.mail_account (
  id uuid primary key,
  company_id uuid not null,
  provider text not null check (provider in ('http', 'test')),
  url text not null default '',
  from_address text not null default '',
  from_name text not null default '',
  sealed_token text,
  unique (company_id)
);
select platform.register_table('purchasing.mail_account', 'up');

create table purchasing.order_send (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references purchasing.order (id),
  channel text not null check (channel in ('email', 'whatsapp')),
  recipient text not null,
  subject text not null default '',
  -- The email to send, encrypted: it holds the link. Emptied once it was sent or given up. WhatsApp has none here.
  sealed_body text,
  status text not null check (status in ('queued', 'sending', 'sent', 'failed')),
  problem text,
  -- A fingerprint of the secret in the link the supplier opens to confirm. The secret itself is not kept.
  link_hash text not null,
  -- WhatsApp: the message in the inbox, which carries the delivery state.
  message_id uuid,
  claimed_at timestamptz,
  sent_by text,
  opened_at timestamptz,
  confirmed_at timestamptz
);
select platform.register_table('purchasing.order_send', 'up');
create index on purchasing.order_send (order_id, created_at);
create index on purchasing.order_send (company_id, status) where status in ('queued', 'sending');
