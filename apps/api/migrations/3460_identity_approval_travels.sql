-- A question asked at a till of a venue server must reach the manager's phone, which talks to the cloud, and the
-- answer must come back. Until now the question stayed on the server where it was asked.
update platform.table_registry set sync = 'both' where table_name = 'identity.approval_request';
create trigger zz_log after insert or update or delete on identity.approval_request
  for each row execute function platform.log_change();
