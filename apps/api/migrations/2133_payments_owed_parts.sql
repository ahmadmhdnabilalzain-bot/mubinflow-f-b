-- Which payment each owed fils comes back from, so that no later refund takes it. As [{"paymentId", "fils"}].
alter table payments.owed_refund add column parts jsonb not null default '[]';
