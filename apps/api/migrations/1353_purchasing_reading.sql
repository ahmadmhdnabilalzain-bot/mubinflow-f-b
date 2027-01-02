-- Reading supplier bills from a picture or a PDF.

-- The key for the reading service. Kept in the cloud, which does the reading: no column called branch_id.
create table purchasing.reader_account (
  id uuid primary key,
  company_id uuid not null,
  provider text not null check (provider in ('claude', 'test')),
  sealed_key text,
  unique (company_id)
);
select platform.register_table('purchasing.reader_account', 'up');

-- A bill being read, then checked by a person. It becomes a supplier bill only when somebody confirms it.
create table purchasing.bill_draft (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  file_id uuid not null,
  file_mime text not null,
  status text not null check (status in ('waiting', 'reading', 'ready', 'failed', 'posted', 'discarded')),
  problem text,
  reading jsonb,
  reader text,
  bill_id uuid,
  claimed_at timestamptz,
  made_by text
);
select platform.register_table('purchasing.bill_draft', 'up');
create index on purchasing.bill_draft (branch_id, created_at desc);
create index on purchasing.bill_draft (company_id, status) where status in ('waiting', 'reading');

-- What a person chose for a wording on a supplier's bills, so that it is filled in the next time.
create table purchasing.line_alias (
  -- Made from company, supplier and wording, so two servers learn into one row.
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  text_key text not null,
  account text not null,
  ingredient_id uuid,
  per_unit_qty bigint,
  unique (company_id, supplier_id, text_key)
);
select platform.register_table('purchasing.line_alias', 'both');
