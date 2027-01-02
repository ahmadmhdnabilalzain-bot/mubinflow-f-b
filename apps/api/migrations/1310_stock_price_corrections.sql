-- A supplier credit that corrects a price, with nothing sent back, makes those goods cheaper. Only added.
create table stock.price_correction (
  id uuid primary key,
  company_id uuid not null,
  price_id uuid not null references stock.price (id),
  credit_id uuid not null,
  fils bigint not null check (fils > 0),
  unique (price_id, credit_id)
);
select platform.register_table('stock.price_correction', 'both', true);
create index on stock.price_correction (price_id);

-- Which corrections are already in the moving average.
create table stock.corrected (
  id uuid primary key,
  company_id uuid not null,
  correction_id uuid not null references stock.price_correction (id),
  unique (correction_id)
);
select platform.register_table('stock.corrected', 'none', true);

-- What was paid, as it stands after corrections. Costs are read from here.
create view stock.price_net with (security_invoker = true) as
  select p.id, p.company_id, p.ingredient_id, p.date, p.qty, p.supplier_id, p.supplier_name, p.source,
         p.source_id, p.line_key, p.receipt_id, p.created_at,
         greatest(0, p.net_fils - coalesce(
           (select sum(c.fils) from stock.price_correction c where c.price_id = p.id), 0))::bigint as net_fils
  from stock.price p;
do $$
declare
  role_name text;
begin
  -- Whoever may read the prices may read them corrected.
  for role_name in
    select distinct grantee from information_schema.role_table_grants
    where table_schema = 'stock' and table_name = 'price' and privilege_type = 'SELECT'
  loop
    execute format('grant select on stock.price_net to %I', role_name);
  end loop;
end $$;
