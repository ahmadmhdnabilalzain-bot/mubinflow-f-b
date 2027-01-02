-- The bank's slip for cash that left a drawer. The table is the till's; the number is from the range of the session
-- that built it, as it has to run after the payments tables exist.
create table payments.bank_deposit_slip (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  movement_id uuid not null,
  slip_number text not null,
  banked_fils integer not null check (banked_fils >= 0),
  file_id uuid,
  confirmed_by uuid,
  confirmed_by_name text not null,
  confirmed_at timestamptz not null,
  unique (company_id, branch_id, movement_id)
);
select platform.register_table('payments.bank_deposit_slip', 'both', true);
