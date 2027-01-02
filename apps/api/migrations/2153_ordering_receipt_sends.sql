-- Who was sent which receipt, so that the page that sends it cannot be used to flood somebody's phone.
create table ordering.receipt_send (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  invoice_id uuid not null,
  phone_hash text not null,
  at timestamptz not null
);
select platform.register_table('ordering.receipt_send', 'up', true);
create index on ordering.receipt_send (company_id, invoice_id);
create index on ordering.receipt_send (company_id, branch_id, at);
