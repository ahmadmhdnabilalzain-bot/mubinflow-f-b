-- What the kitchen ticked off on the plan to thaw and prepare: one mark per branch, day and ingredient.
create table purchasing.prep_tick (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  day date not null,
  ingredient_id uuid not null,
  by_name text not null,
  at timestamptz not null,
  unique (branch_id, day, ingredient_id)
);
select platform.register_table('purchasing.prep_tick', 'up');
