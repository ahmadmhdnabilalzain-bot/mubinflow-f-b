-- What on the shelves is still a supplier's: added by a delivery on consignment, taken off when it is billed or given
-- back. Stock is counted with it and valued without it.
create table stock.consigned (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  qty bigint not null,
  source_id uuid not null,
  line_key text not null,
  unique (source_id, line_key)
);
select platform.register_table('stock.consigned', 'up', true);
create index on stock.consigned (branch_id, ingredient_id);
