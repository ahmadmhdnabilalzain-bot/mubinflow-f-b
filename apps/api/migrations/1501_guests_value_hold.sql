-- A card whose money a card company is taking back is not spent while the case is open, or after it is lost.
alter table guests.value_account add column held boolean not null default false;
