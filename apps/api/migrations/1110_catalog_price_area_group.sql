-- A price can belong to a part of the room, such as the terrace, or to a group of guests, such as staff of the
-- office next door. Null areas means everywhere. No group means every guest.
alter table catalog.price_rule add column area_ids uuid[];
alter table catalog.price_rule add column guest_tags text[] not null default '{}';
