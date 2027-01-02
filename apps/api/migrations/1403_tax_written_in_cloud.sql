-- Charges and the front of document numbers are set in the cloud only: a venue server receives them and never writes
-- them. The triggers are the same for 'both' and 'up', so the registry row is all that changes.
update platform.table_registry set sync = 'up' where table_name in ('tax.fee_profile', 'tax.number_series');
