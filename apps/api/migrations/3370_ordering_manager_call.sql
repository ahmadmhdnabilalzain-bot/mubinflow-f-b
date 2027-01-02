-- A guest who is not happy may call the manager, quietly (docs/EXTRAS.md, E50).
alter table ordering.guest_call drop constraint guest_call_kind_check;
alter table ordering.guest_call add constraint guest_call_kind_check
  check (kind in ('waiter', 'bill', 'bill_cash', 'bill_card', 'manager'));
