-- Practise mode after go-live is a way to take cash for nothing, so a training shift runs on one screen only, and what
-- was made in it can be counted when it ends.
alter table ordering.training add column screen_id uuid;
alter table ordering.training add column screen_name text;
-- Started when the venue was already selling: the owner is told, and told again at the end.
alter table ordering.training add column live boolean not null default false;
alter table ordering.guest_order add column training_id uuid;
create index on ordering.guest_order (training_id) where training_id is not null;
