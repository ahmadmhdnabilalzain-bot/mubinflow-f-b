-- Receipts waiting to be emailed. The guest can ask on a venue server, which holds no email account, so the request
-- waits here and is sent by the server that does. Address and link are sealed, and cleared once it has been tried.
create table ordering.receipt_email (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  invoice_id uuid not null,
  address_sealed text,
  link_sealed text,
  language text not null check (language in ('en', 'ar')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  problem text,
  at timestamptz not null
);
select platform.register_table('ordering.receipt_email', 'both');
create index on ordering.receipt_email (company_id, at) where status = 'queued';
