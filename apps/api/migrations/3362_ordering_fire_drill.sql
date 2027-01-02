-- A practice shift can be a fire drill: ten minutes as if the card machine or the internet were gone.
alter table ordering.training add column drill text check (drill in ('no_card', 'no_internet'));
