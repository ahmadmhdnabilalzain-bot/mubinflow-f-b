-- Goods and samples given away for nothing, for the deemed supply rule. A mistake is corrected by a negative line.
create table tax.free_supply (
  id uuid primary key,
  company_id uuid not null,
  legal_entity_id uuid,
  date date not null,
  recipient text,
  description text not null,
  value_fils bigint not null check (value_fils <> 0),
  added_by uuid
);
create index on tax.free_supply (company_id, date);
select platform.register_table('tax.free_supply', 'up', true);
