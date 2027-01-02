-- Waste weighed by fraction, as big restaurants have to sort it (docs/research/02, 6). Only added: a wrong weight is
-- taken back with a minus line that says why.
create table compliance.sorted_waste (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  weighed_on date not null,
  fraction text not null check (fraction in ('food', 'paper_cardboard', 'plastic', 'glass', 'metal', 'general')),
  -- Thousandths of a gram.
  qty_milli bigint not null check (qty_milli <> 0),
  collector text,
  note text,
  recorded_by_name text not null,
  recorded_at timestamptz not null,
  check (qty_milli > 0 or note is not null)
);
select platform.register_table('compliance.sorted_waste', 'up', true);
create index on compliance.sorted_waste (company_id, branch_id, weighed_on desc);
