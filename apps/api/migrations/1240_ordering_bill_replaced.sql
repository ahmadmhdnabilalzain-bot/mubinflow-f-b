-- The order changed after this bill had been printed: the paper handed out before no longer counts.
alter table ordering.guest_check add column replaced_bill boolean not null default false;
