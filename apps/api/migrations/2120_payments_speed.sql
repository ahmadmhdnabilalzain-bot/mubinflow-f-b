-- What is left of a deposit is worked out from the payments that used it, which were looked for one deposit at a time
-- through the whole table.
create index payment_used_value on payments.payment (value_account_id) where value_account_id is not null;
create index payment_deposits on payments.payment (branch_id) where purpose = 'deposit';
-- The list of payouts counts each one's payments: without this, by reading all of them for every payout.
create index payout_items on payments.settlement_item (settlement_id);
