-- Who made a key, so that an assistant using it can never do more than that person may today. Keys made before
-- have nobody and are not taken by the assistant address.
alter table integrations.api_key add column made_by_id uuid;
