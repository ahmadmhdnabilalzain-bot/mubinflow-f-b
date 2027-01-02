-- When a table that paid was made ready for the next party.
alter table ordering.order_table add column cleared_at timestamptz;
