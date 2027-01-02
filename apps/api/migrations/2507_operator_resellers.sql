-- Resellers: firms that sell the system on. Their own staff, customers, prices, support contact and books.
create table operator.reseller (
  id uuid primary key,
  name text not null,
  support_phone text,
  support_email text,
  support_hours text,
  -- The company its invoices are written by, as for the seller itself.
  seller_company_id uuid,
  seller_branch_id uuid,
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
-- Its own price list. A code without a row costs what the seller's list says.
create table operator.reseller_price (
  reseller_id uuid not null references operator.reseller (id),
  code text not null references operator.plan (code),
  monthly_fils bigint not null check (monthly_fils >= 0),
  yearly_fils bigint not null check (yearly_fils >= 0),
  primary key (reseller_id, code)
);
do $$
declare
  name text;
begin
  foreach name in array array['operator.reseller', 'operator.reseller_price'] loop
    execute format('alter table %s enable row level security', name);
    execute format('alter table %s force row level security', name);
    -- A company reads who it buys from and what that costs; only work across companies changes it.
    execute format('create policy read_all on %s for select using (true)', name);
    execute format('create policy system_only on %s using ((select platform.is_system())) with check ((select platform.is_system()))', name);
    execute format('grant select, insert, update, delete on %s to mubinflow_app', name);
  end loop;
end $$;

-- null: one of the seller's own people.
alter table operator.staff add column reseller_id uuid references operator.reseller (id);

-- Which reseller a customer buys from. A company without a row buys from the seller.
create table operator.customer_of (
  id uuid primary key,
  company_id uuid not null unique,
  reseller_id uuid not null references operator.reseller (id)
);
select platform.register_table('operator.customer_of', 'none');
