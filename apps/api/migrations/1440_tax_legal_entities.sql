-- One company, several tax numbers. Null always means the company itself, which is every record written before.
alter table tax.purchase add column legal_entity_id uuid;
alter table tax.other_sale add column legal_entity_id uuid;
alter table tax.incoming_einvoice add column legal_entity_id uuid;

-- Each of the companies has its own numbers in a branch, also after the branch moves from one to another.
alter table tax.number_series add column legal_entity_id uuid;
alter table tax.number_series drop constraint number_series_branch_id_key;
create unique index on tax.number_series (company_id, branch_id, coalesce(legal_entity_id, company_id));

-- Each files its own return; a tax group files one, under the first of its members.
alter table tax.vat_return add column legal_entity_id uuid;
alter table tax.vat_return drop constraint vat_return_company_id_period_from_key;
create unique index on tax.vat_return (company_id, coalesce(legal_entity_id, company_id), period_from);

-- Stock sent from a branch of one of the companies to a branch of another: a supply between two taxable persons.
-- Written once, as it happened. returned: the goods came back, and the amounts are negative.
create table tax.intercompany (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  transfer_id uuid not null,
  returned boolean not null default false,
  number text not null,
  date date not null,
  from_entity_id uuid not null,
  to_entity_id uuid not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  seller jsonb not null,
  buyer jsonb not null,
  unique (company_id, transfer_id, returned)
);
select platform.register_table('tax.intercompany', 'up', true);
create index on tax.intercompany (company_id, date);
