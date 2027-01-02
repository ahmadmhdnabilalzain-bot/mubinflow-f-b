-- An online booking taken while the venue's own server could not be reached: either a request waiting for a yes, or
-- confirmed without knowing what the venue had written down.
alter table reservations.reservation
  add column confirm_by timestamptz,
  add column blind boolean not null default false,
  add column declined boolean not null default false;
create index on reservations.reservation (company_id, confirm_by) where confirm_by is not null;
