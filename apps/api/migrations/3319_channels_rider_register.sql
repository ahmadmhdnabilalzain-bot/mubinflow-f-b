-- What the rider register holds beyond the papers, and the day the rider's kit was last checked
-- (Cabinet Decision 174/2026, Art. 10; RTA Dubai rider rules).
alter table channels.driver add column birth_date date;
alter table channels.driver add column vehicle text not null default 'motorcycle'
  check (vehicle in ('motorcycle', 'car', 'bicycle'));
alter table channels.driver add column vehicle_year smallint check (vehicle_year between 1980 and 2100);
alter table channels.driver add column kit_checked_on date;
