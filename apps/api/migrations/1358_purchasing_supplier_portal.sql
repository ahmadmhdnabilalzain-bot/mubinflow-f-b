-- A supplier's own page, opened by a link. Only a fingerprint of the link's secret is kept.
create table purchasing.supplier_link (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  link_hash text not null,
  created_at timestamptz not null,
  created_by_name text,
  opened_at timestamptz,
  revoked_at timestamptz
);
select platform.register_table('purchasing.supplier_link', 'up');
create index on purchasing.supplier_link (company_id, supplier_id);

-- What a supplier sent through that page. Nothing takes effect until somebody here accepts it.
create table purchasing.supplier_submission (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  link_id uuid not null references purchasing.supplier_link (id),
  created_at timestamptz not null,
  kind text not null check (kind in ('confirm', 'change', 'delivery_note', 'bill', 'prices')),
  order_id uuid references purchasing.order (id),
  file_id uuid,
  reference text,
  note text,
  -- change: [{ orderLineId, packs }]; prices: [{ ingredientId, packName, packQty, priceFils }].
  lines jsonb not null default '[]',
  expected_on date,
  status text not null default 'new' check (status in ('new', 'accepted', 'declined')),
  answered_by_name text,
  reason text
);
select platform.register_table('purchasing.supplier_submission', 'up');
create index on purchasing.supplier_submission (company_id, status, created_at desc);
