-- A car whose owner went home without it, after drinks: still with the valet, collected another day.
alter table nightlife.valet_ticket drop constraint valet_ticket_status_check;
alter table nightlife.valet_ticket add constraint valet_ticket_status_check
  check (status in ('parked', 'asked', 'ready', 'returned', 'overnight'));
