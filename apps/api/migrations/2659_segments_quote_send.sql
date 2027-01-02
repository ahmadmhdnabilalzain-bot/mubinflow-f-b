-- Quotations sent to clients, and who accepted on the client's page.
create table segments.quote_send (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null,
  version integer not null,
  channel text not null check (channel in ('email', 'whatsapp')),
  recipient text not null,
  language text not null check (language in ('en', 'ar')),
  -- The secret in the client's link, encrypted: it is needed again when the queued email is sent.
  link_sealed text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  problem text,
  message_id uuid,
  at timestamptz not null,
  sent_by text not null
);
select platform.register_table('segments.quote_send', 'both');
create index on segments.quote_send (event_id);
create index on segments.quote_send (company_id) where status = 'queued' and channel = 'email';

alter table segments.event add column accepted_by text;
