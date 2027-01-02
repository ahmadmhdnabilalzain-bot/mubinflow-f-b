-- A tip the guest wrote on the card slip is keyed in after the payment was taken. Payments are only added, so it
-- is a payment of its own: nothing towards the bill, the tip, and the card payment it belongs to.
alter table payments.payment add column tips_payment_id uuid;
create index on payments.payment (tips_payment_id) where tips_payment_id is not null;
