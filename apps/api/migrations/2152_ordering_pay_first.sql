-- An order that reaches the kitchen only once it is paid. While it is open this is the moment it is given up; on an
-- order that was cancelled it says that it was never paid.
alter table ordering.guest_order add column pay_by timestamptz;
create index on ordering.guest_order (company_id, branch_id, pay_by) where pay_by is not null and status = 'open';
