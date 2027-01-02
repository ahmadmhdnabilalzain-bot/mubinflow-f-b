-- Money a credit note from the back office says goes back, until it is handed over. What has been handed over is in
-- payments.refund under this row's id, so this row is only added.
create table payments.owed_refund (
  -- The asker's own id for this credit note, so that asking twice is one.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- The bill, or for an invoice made away from the till the invoice's own.
  check_id uuid not null,
  -- The payments the money can go back to.
  payment_ids uuid[] not null,
  invoice_id uuid not null,
  invoice_number text not null,
  credit_note_id uuid not null,
  credit_note_number text not null,
  customer text,
  reason text not null,
  amount_fils integer not null check (amount_fils >= 0),
  at timestamptz not null
);
select platform.register_table('payments.owed_refund', 'up', true);
create index on payments.owed_refund (branch_id, at);
create index on payments.owed_refund (check_id);
