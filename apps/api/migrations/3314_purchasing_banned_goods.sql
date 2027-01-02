-- Who allowed goods on an order that the single-use rules ban, so that the delivery of it is not stopped again at the door.
alter table purchasing.order add column banned_approved_by uuid;
