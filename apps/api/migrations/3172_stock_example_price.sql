-- A typical purchase price shown for a new venue until its first supplier bill. It is never part of the accounts or
-- of the cost of a real sale: only the screen of dish costs reads it, and only for what was never bought.
create table stock.example_price (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  net_fils bigint not null check (net_fils > 0),
  qty bigint not null check (qty > 0),
  unique (company_id, ingredient_id)
);
select platform.register_table('stock.example_price', 'both');
