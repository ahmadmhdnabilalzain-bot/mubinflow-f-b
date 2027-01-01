-- A corrected invoice (wrong buyer) takes the place of a credited one, for the same check.
alter table tax.invoice add column replaces_invoice_id uuid references tax.invoice (id);
alter table tax.invoice add column supply_date date;
alter table tax.invoice drop constraint invoice_check_id_key;
create unique index invoice_one_per_check on tax.invoice (company_id, check_id) where replaces_invoice_id is null;
create unique index invoice_one_replacement on tax.invoice (replaces_invoice_id) where replaces_invoice_id is not null;

-- Who printed a document and when, so a second print is marked as a copy.
create table tax.print_log (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  document_id uuid not null,
  printed_at timestamptz not null,
  staff_id uuid
);
select platform.register_table('tax.print_log', 'up', true);
create index on tax.print_log (document_id);
