-- Which guest was at which order, kept so that a recall can reach the people who ate from a batch.
create table compliance.order_guest (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  guest_id uuid not null,
  unique (branch_id, order_id, guest_id)
);
select platform.register_table('compliance.order_guest', 'up', true);
