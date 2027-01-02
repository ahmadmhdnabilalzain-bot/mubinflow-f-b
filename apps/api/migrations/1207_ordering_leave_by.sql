-- A table that has to be free by a time: from its booking, or said by staff.
alter table ordering.guest_order add column leave_by timestamptz;
