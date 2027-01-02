-- That cash taken to the bank arrived there: the number on the bank's slip, and a picture of it.
create table payments.deposit_slip (
  id uuid primary key,
  company_id uuid not null,
  movement_id uuid not null,
  reference text not null,
  slip_file_id uuid,
  confirmed_by text not null,
  confirmed_at timestamptz not null,
  unique (company_id, movement_id)
);
select platform.register_table('payments.deposit_slip', 'both');
