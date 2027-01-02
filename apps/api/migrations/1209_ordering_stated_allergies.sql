-- Allergens a guest told us who did not ask to be remembered: kept for this visit, then taken off the order.
alter table ordering.guest_order add column stated_allergies text[] not null default '{}';
