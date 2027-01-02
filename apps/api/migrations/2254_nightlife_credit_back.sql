-- Entry credit comes back to the wristband when what it paid for is given free or taken off the bill. The log of
-- credit stays add-only: giving back is a row below zero.
alter table nightlife.credit_use drop constraint credit_use_amount_fils_check;
alter table nightlife.credit_use add constraint credit_use_amount_fils_check check (amount_fils <> 0);
