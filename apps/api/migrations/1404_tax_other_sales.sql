-- Sales that are not bills of guests, such as used equipment. The VAT return declares them with the other sales.
create table tax.other_sale (
  id uuid primary key,
  company_id uuid not null,
  source_id uuid not null,
  number text not null,
  date date not null,
  party text not null,
  party_trn text,
  emirate text not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  unique (company_id, source_id)
);
select platform.register_table('tax.other_sale', 'up', true);
create index on tax.other_sale (company_id, date);
