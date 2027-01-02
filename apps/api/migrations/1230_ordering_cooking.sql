-- When the kitchen started on a ticket, so the screen can say when to start each of its other dishes.
alter table ordering.ticket add column started_at timestamptz;
