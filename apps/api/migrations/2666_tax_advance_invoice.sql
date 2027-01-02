-- A tax invoice for money taken in advance, such as a booking deposit, where the business chose to issue one at
-- receipt. It is credited again when the money is used or given back, so that no supply is taxed twice.
alter table tax.invoice add column advance boolean not null default false;
