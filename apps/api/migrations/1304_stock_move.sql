-- Moving stock from one store room of a branch to another.
alter table stock.movement drop constraint movement_kind_check;
alter table stock.movement add constraint movement_kind_check check (kind in ('opening', 'receipt', 'return', 'sale',
  'sale_reversed', 'count', 'waste', 'staff_meal', 'production_in', 'production_out', 'transfer_in', 'transfer_out',
  'join', 'move'));
