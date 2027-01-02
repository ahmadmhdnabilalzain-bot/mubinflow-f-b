-- Minutes of the month, branch by branch, as known when the payroll was worked out. Hours that reach us after the
-- month is locked are told apart from these and count in the next month's sharing of tips and service charge.
alter table people.payroll_line add column branch_minutes jsonb not null default '{}';
