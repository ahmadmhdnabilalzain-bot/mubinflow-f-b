-- Dubai Food Code: pork is prepared apart, with its own utensils. A station marked for it gets every dish with pork.
alter table ordering.station add column takes_pork boolean not null default false;
