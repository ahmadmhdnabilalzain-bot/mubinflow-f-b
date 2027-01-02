-- Food paid ahead that is to be on the table as the fast is broken. The order keeps the mark, so that a time
-- typed in later moves it.
alter table ordering.guest_order add column at_maghrib boolean not null default false;
