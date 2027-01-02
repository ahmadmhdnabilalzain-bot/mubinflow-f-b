-- A card payment a person confirmed because the card machine's answer was lost: why, and who said so.
alter table payments.attempt add column hand_reason text;
alter table payments.attempt add column hand_by_name text;
