-- Neighbours' prices, noted by hand: what a place nearby asks for the same thing as one of our dishes.
create table insights.neighbour_price (
  id uuid primary key,
  company_id uuid not null,
  -- A neighbour is the neighbour of one branch.
  branch_id uuid not null,
  item_id uuid not null,
  place text not null,
  price_fils integer not null check (price_fils > 0),
  seen_on date not null,
  removed boolean not null default false
);
select platform.register_table('insights.neighbour_price', 'both');
create index on insights.neighbour_price (company_id, branch_id, item_id);
