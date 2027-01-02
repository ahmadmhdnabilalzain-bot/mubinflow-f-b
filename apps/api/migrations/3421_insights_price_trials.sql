-- A price tried on one dish in one branch for two weeks. The price itself is a price rule of the menu with those dates;
-- this keeps what is needed to say afterwards whether it paid.
create table insights.price_trial (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null,
  -- What the dish cost the guest there before, and during the trial. With VAT, as on the menu.
  old_fils integer not null check (old_fils > 0),
  new_fils integer not null check (new_fils > 0),
  starts_on date not null,
  ends_on date not null,
  -- The menu's price rule that carries the price.
  rule_id uuid not null,
  -- Stopped early, or kept for good after it ended.
  stopped_on date,
  kept boolean not null default false,
  by_name text not null
);
select platform.register_table('insights.price_trial', 'both');
create index on insights.price_trial (company_id, branch_id, item_id);
