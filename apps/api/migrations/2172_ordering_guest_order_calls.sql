-- A table that ordered from a phone is put on the floor's list too, so that the till rings for it.
-- Such a call comes from the order, which does not always have a visit of a phone behind it.
alter table ordering.guest_call alter column visit_id drop not null;
alter table ordering.guest_call drop constraint guest_call_kind_check;
alter table ordering.guest_call
  add constraint guest_call_kind_check check (kind in ('waiter', 'bill', 'bill_cash', 'bill_card', 'order'));
