-- Some companies cannot close a payment page. One we gave up on stays payable, so it is asked about until then.
alter table payments.attempt add column follow_until timestamptz;
