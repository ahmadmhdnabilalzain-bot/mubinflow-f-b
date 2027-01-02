-- A plan month that is due is asked for by itself (7.12.13), without any card being kept.

alter table guests.subscription
  -- Since when it waits for its money: the grace days ran out.
  add column lapsed_on date,
  -- Messages sent about the month that ends on reminded_for: the first ask and two reminders.
  add column reminded smallint not null default 0,
  add column reminded_for date;
