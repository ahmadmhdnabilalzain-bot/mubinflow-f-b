-- What one base unit cost in the newest delivery of each ingredient, in any branch. A venue server holds only its own
-- movements; with this it values its shelves as the cloud does when it books them. Written by whoever does the work of
-- the whole company.
create table stock.delivery_cost (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  unit_cost_micro bigint not null,
  delivered_at timestamptz not null,
  -- Which delivery it was. Of two at the same instant every server takes the same one.
  movement_id uuid not null,
  unique (ingredient_id)
);
select platform.register_table('stock.delivery_cost', 'both');
