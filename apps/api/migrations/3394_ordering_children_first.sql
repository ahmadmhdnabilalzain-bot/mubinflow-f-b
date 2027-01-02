-- The ticket says that it holds a child's food, so the kitchen makes it first.
alter table ordering.ticket add column for_children boolean not null default false;
