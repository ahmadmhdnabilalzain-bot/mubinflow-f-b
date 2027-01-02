-- Used cooking oil handed to a licensed collector: when, how much, on which manifest. Only added.
create table compliance.oil_collection (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  collected_on date not null,
  -- Thousandths of a litre.
  litres_milli bigint not null check (litres_milli > 0),
  manifest_no text not null,
  collector text not null,
  note text,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.oil_collection', 'up', true);
create index on compliance.oil_collection (company_id, branch_id, collected_on desc);
