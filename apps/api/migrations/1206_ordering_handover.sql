-- Curbside and drive-thru: a takeaway that is handed to a car. The channel stays what it is, so that everything
-- that depends on it, such as packing and what may leave the premises, stays right.
alter table ordering.guest_order add column handover text check (handover in ('curbside', 'drive_thru'));
alter table ordering.guest_order add column car text;
alter table ordering.guest_order add column car_here_at timestamptz;
