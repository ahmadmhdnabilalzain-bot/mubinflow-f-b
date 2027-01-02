-- Cash is handed back in coins that exist. amount_fils and tip_fils stay what is counted against the payment;
-- rounding_fils is what the coin made of it, so that cash handed over = amount + tip + rounding.
alter table payments.refund add column rounding_fils integer not null default 0;
