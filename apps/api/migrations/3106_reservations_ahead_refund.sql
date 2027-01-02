-- What was paid ahead and must go back because the venue cancelled, or within the rule the guest accepted.
alter table reservations.reservation
  add column ahead_refund text check (ahead_refund in ('due', 'done'));
