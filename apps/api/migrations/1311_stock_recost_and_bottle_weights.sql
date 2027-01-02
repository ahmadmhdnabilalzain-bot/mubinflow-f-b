-- What a bill entered late changed about the cost of dishes already sold. The sale itself is never rewritten.
create table stock.recost (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  line_id uuid not null,
  part integer not null default 0,
  ingredient_id uuid not null references stock.ingredient (id),
  bill_id uuid not null,
  delta_micro bigint not null,
  unique (line_id, part, ingredient_id, bill_id)
);
select platform.register_table('stock.recost', 'up', true);
create index on stock.recost (line_id, part);

-- An open bottle is weighed: what it weighs full and empty says how much is left.
alter table stock.ingredient add column bottle_full_g integer, add column bottle_tare_g integer;
