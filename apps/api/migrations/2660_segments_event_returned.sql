-- Money given back on a part of an event. A credit note alone takes the amount off what the client owes; only what was
-- also given back is owed, and can be taken, again.
alter table segments.event_invoice add column returned_fils integer not null default 0;
