-- A yes from a manager's phone is for the one request they were shown.
alter table identity.approval_request add column action jsonb;
alter table identity.approval add column action_hash text;
