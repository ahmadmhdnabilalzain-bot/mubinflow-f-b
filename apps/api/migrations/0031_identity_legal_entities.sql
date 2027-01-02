-- One company can trade through several companies of its own, each with its own tax number.
-- The first one is the company itself: its id is the company's id and its details stay on identity.company, so a
-- business with one has nothing new to keep. The others are rows here.
create table identity.legal_entity (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  trn text check (trn ~ '^1[0-9]{13}3$'),
  vat_registered_on date,
  trade_licence_no text,
  address text,
  address_ar text,
  emirate text not null check (emirate in ('AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'))
);
select platform.register_table('identity.legal_entity', 'both');
create unique index on identity.legal_entity (company_id, trn) where trn is not null;

-- Which one a branch belongs to, from a day on. Before the first row a branch belongs to the company itself.
create table identity.branch_entity (
  id uuid primary key,
  company_id uuid not null,
  -- Not branch_id: every venue must know where every branch belongs, to see what moves between two of them.
  of_branch_id uuid not null,
  entity_id uuid not null,
  from_date date not null,
  unique (company_id, of_branch_id, from_date)
);
select platform.register_table('identity.branch_entity', 'both');

alter table identity.company
  add column vat_registered_on date,
  add column registered_address text,
  add column registered_address_ar text,
  add column registered_emirate text;
