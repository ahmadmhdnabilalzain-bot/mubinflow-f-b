-- What the bank's slip says was paid in, to be held against what left the drawer. Numbered from the range of the
-- session that added it, as it has to run after the table exists.
alter table payments.deposit_slip add column banked_fils integer check (banked_fils >= 0);
