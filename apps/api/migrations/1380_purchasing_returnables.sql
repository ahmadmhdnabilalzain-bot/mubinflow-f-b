-- Containers that go back to the supplier: kegs, crates, gas bottles, deposit bottles.
create table purchasing.returnable (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  name text not null,
  name_ar text,
  kind text not null check (kind in ('keg', 'crate', 'gas', 'bottle', 'other')),
  deposit_fils bigint not null default 0 check (deposit_fils >= 0),
  -- How long one may stay before somebody is reminded. Null: never.
  return_days integer check (return_days > 0),
  status text not null default 'active' check (status in ('active', 'archived'))
);
select platform.register_table('purchasing.returnable', 'both');

-- What came, what went back, what was not found, and what the supplier gave back of the money. Only added.
create table purchasing.returnable_move (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  returnable_id uuid references purchasing.returnable (id),
  type text not null check (type in ('received', 'returned', 'missing', 'settled')),
  qty integer not null default 0 check (qty >= 0),
  fils bigint not null check (fils >= 0),
  bill_id uuid references purchasing.bill (id),
  how text check (how in ('bill', 'bank', 'cash')),
  note text,
  date date not null,
  by_name text not null,
  at timestamptz not null,
  check ((type = 'settled') = (returnable_id is null))
);
select platform.register_table('purchasing.returnable_move', 'up', true);
create index on purchasing.returnable_move (company_id, branch_id, returnable_id);
create index on purchasing.returnable_move (company_id, bill_id);
