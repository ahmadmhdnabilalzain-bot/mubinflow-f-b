-- Money an account brings to the till. It is written as a charge below nothing, with the branch that took it, so that it
-- works at a venue server that is offline and frees the credit limit there at once.
alter table ledger.charge drop constraint charge_source_type_check;
alter table ledger.charge add constraint charge_source_type_check
  check (source_type in ('sale', 'refund', 'opening', 'till'));
