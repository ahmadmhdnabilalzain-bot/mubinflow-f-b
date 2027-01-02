-- Who bought a gift card, pass or credit at the till, so that a lost code can be found again. Only a fingerprint of
-- the phone number is kept.
create table payments.value_buyer (
  -- The sale's payment.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  phone_hash text not null
);
select platform.register_table('payments.value_buyer', 'up', true);
create index on payments.value_buyer (branch_id, phone_hash);
