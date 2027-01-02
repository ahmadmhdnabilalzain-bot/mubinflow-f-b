-- Asked on every change to an order: whether entry credit or a table's minimum hangs on it.
create index on nightlife.credit_use (company_id, order_id);
create index on nightlife.vip_booking (company_id, order_id);
