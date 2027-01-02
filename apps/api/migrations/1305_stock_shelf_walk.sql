-- The order in which a person walks past things, set per branch.
alter table stock.branch_ingredient add column walk_order integer check (walk_order >= 0);

-- Printed codes on packs and bottles. Several codes can mean one ingredient, such as two brands of it.
create table stock.barcode (
  -- Made from company and code, so that two servers learn a code into one row.
  id uuid primary key,
  company_id uuid not null,
  code text not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  unique (company_id, code)
);
select platform.register_table('stock.barcode', 'both');
