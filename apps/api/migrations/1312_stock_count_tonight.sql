-- A count of only what matters tonight.
alter table stock.count drop constraint count_kind_check,
  add constraint count_kind_check check (kind in ('full', 'daily', 'place', 'tonight'));
