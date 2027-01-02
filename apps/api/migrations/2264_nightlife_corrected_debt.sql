-- A walk-out's bill can be corrected. The debt comes down with the credit note, to nothing when the whole bill was wrong.
alter table nightlife.walk_out_debt drop constraint walk_out_debt_state_check;
alter table nightlife.walk_out_debt
  add constraint walk_out_debt_state_check check (state in ('owed', 'written_off', 'collected', 'corrected'));
alter table nightlife.walk_out_debt drop constraint walk_out_debt_amount_fils_check;
alter table nightlife.walk_out_debt add constraint walk_out_debt_amount_fils_check check (amount_fils >= 0);
