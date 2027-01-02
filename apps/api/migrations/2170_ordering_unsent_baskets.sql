-- That a device holds items for an order that are not sent yet, so that other staff know. Only whose and how many:
-- the items stay on the device. For the screens of the server that takes the orders, so it is never synced.
create table ordering.unsent_basket (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  holder uuid not null,
  holder_name text not null,
  items int not null check (items > 0),
  noted_at timestamptz not null,
  unique (order_id, holder)
);
select platform.register_table('ordering.unsent_basket', 'none', false);
