-- Equipment bought on a supplier bill is an asset like any other. Its bill already booked the money.
alter table ledger.asset drop constraint asset_paid_from_check;
alter table ledger.asset add constraint asset_paid_from_check
  check (paid_from in ('bank', 'petty_cash', 'cash_safe', 'owner_capital', 'owned_before', 'supplier_bill'));
-- returned: all of it went back to the supplier.
alter table ledger.asset drop constraint asset_status_check;
alter table ledger.asset add constraint asset_status_check
  check (status in ('in_use', 'sold', 'scrapped', 'returned'));

-- What suppliers credited on equipment. Kept by the asset's id, which is known before the asset exists, so that a
-- credit and its bill may arrive in either order, and each credit counts once.
create table ledger.asset_credit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  asset_id uuid not null,
  credit_id uuid not null,
  amount_fils bigint not null check (amount_fils > 0),
  unique (company_id, credit_id, asset_id)
);
select platform.register_table('ledger.asset_credit', 'up', true);
create index on ledger.asset_credit (asset_id);
