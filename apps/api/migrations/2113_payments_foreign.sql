-- Cash paid in another currency: what was handed over, and what it was taken to be worth.
alter table payments.payment add column foreign_currency text;
alter table payments.payment add column foreign_minor integer;
alter table payments.payment add column foreign_fils integer;

-- The foreign notes of a counted shift, by currency.
alter table payments.shift add column foreign_count jsonb;
