-- A happy hour often leaves some drinks out: premium brands, or bottles.
alter table catalog.price_rule add column exclude_item_ids uuid[] not null default '{}';
