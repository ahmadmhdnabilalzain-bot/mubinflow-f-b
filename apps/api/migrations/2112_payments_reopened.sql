-- Invoices whose bill was opened again: they were credited and are no longer offered for printing or refunds.
create table payments.reopened_invoice (
  -- The invoice's id.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  at timestamptz not null
);
select platform.register_table('payments.reopened_invoice', 'up', true);
