-- What may stand in for what when it runs out, and how much of it.
create table stock.substitute (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  substitute_id uuid not null references stock.ingredient (id),
  -- 10000 = the same quantity.
  ratio_bp integer not null check (ratio_bp > 0 and ratio_bp <= 100000),
  -- Recipes it may be used in: menu items, options or prepared items. Empty means every recipe.
  targets uuid[] not null default '{}',
  note text,
  archived boolean not null default false,
  check (substitute_id <> ingredient_id)
);
select platform.register_table('stock.substitute', 'both');

-- When a branch was using one.
create table stock.substitution (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  substitute_rule_id uuid not null references stock.substitute (id),
  started_at timestamptz not null,
  started_by_name text,
  ended_at timestamptz
);
select platform.register_table('stock.substitution', 'up');
create index on stock.substitution (branch_id) where ended_at is null;
