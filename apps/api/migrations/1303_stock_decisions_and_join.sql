-- Two ingredients that are the same thing are joined into one. The other keeps its history and points at the keeper.
alter table stock.ingredient add column merged_into uuid;

-- Stock moved from a joined ingredient to the keeper. The value moves with it, so the books do not change.
alter table stock.movement drop constraint movement_kind_check;
alter table stock.movement add constraint movement_kind_check check (kind in ('opening', 'receipt', 'return', 'sale',
  'sale_reversed', 'count', 'waste', 'staff_meal', 'production_in', 'production_out', 'transfer_in', 'transfer_out',
  'join'));

-- What the owner decided about a change made on two servers at once, so that it is not asked again. Decided in the
-- cloud only.
create table stock.decision (
  -- Made from company and key.
  id uuid primary key,
  company_id uuid not null,
  key text not null,
  by_name text,
  unique (company_id, key)
);
select platform.register_table('stock.decision', 'up', true);
