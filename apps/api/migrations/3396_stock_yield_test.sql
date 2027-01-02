-- What really came out of what came in, as weighed. Only added to. The ingredient's usable share is set from these.
create table stock.yield_test (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  in_qty bigint not null check (in_qty > 0),
  out_qty bigint not null check (out_qty > 0 and out_qty <= in_qty),
  note text,
  by_name text not null,
  at timestamptz not null,
  sending_key uuid not null,
  unique (company_id, sending_key)
);
select platform.register_table('stock.yield_test', 'up', true);
create index on stock.yield_test (ingredient_id, at desc);
