-- A paid check opened again remembers the invoice that was credited for it, until the new one is issued.
alter table ordering.guest_check add column reopened_invoice_id uuid;

-- Money given back from a re-opened check because the bill became smaller: a row of its own, with less than
-- nothing, naming the payment it came out of. Payments stay as they were written.
alter table ordering.check_payment add column returns_payment_id uuid;
alter table ordering.check_payment drop constraint check_payment_amount_fils_check;
alter table ordering.check_payment add constraint check_payment_amount_fils_check
  check (amount_fils >= 0 or returns_payment_id is not null);
