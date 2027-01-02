-- The part of the venue the liquor licence covers.
alter table floor.area add column licensed boolean not null default false;
