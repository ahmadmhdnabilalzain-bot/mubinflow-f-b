-- Which advance tax invoices stand for which deposit: fils issued (positive) and credited again (negative).
create table payments.deposit_invoice (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  deposit_id uuid not null,
  invoice_id uuid not null,
  fils bigint not null check (fils <> 0),
  at timestamptz not null
);
create index on payments.deposit_invoice (company_id, deposit_id);
select platform.register_table('payments.deposit_invoice', 'up', true);
