-- A deposit held while a guest has the shisha pipe. The money itself is a deposit of payments.
alter table nightlife.shisha_session
  add column deposit_payment_id uuid,
  add column deposit_fils bigint not null default 0 check (deposit_fils >= 0),
  add column deposit_state text not null default 'none' check (deposit_state in ('none', 'held', 'returned', 'kept'));
