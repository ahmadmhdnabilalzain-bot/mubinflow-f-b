-- What was sold of alcohol, one row a line of an invoice or credit note, for the holder of the licence
-- (DCT Abu Dhabi Circular 3/2021). Filled from the tax events and only added. A credit note adds minus rows.
create table compliance.alcohol_sale (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  document_id uuid not null,
  line_id uuid not null,
  document_number text not null,
  credit boolean not null,
  sold_at timestamptz not null,
  business_day date not null,
  item_name text not null,
  item_name_ar text,
  -- Thousandths of a portion, or of a gram when sold by weight.
  qty bigint not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  unique (company_id, document_id, line_id)
);
select platform.register_table('compliance.alcohol_sale', 'up', true);
create index on compliance.alcohol_sale (company_id, branch_id, business_day);
