-- The business day whose allowance a package posting counts against: the day the meal was ordered, also for money
-- given back later.
alter table segments.room_posting add column allowance_day date;
update segments.room_posting set allowance_day = business_day;
