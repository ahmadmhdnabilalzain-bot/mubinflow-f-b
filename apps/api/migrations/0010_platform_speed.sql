-- Announcements are delivered oldest first. With an index in that order the next one is found at once, however many
-- wait: without it every delivery sorted them all, so a backlog made itself slower.
create index event_delivery_in_order on platform.event_delivery (event_id) where status = 'pending';
