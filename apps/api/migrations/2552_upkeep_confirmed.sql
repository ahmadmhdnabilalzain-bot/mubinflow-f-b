-- Venue only: how far the cloud has confirmed our changes. A cloud that knows less than this has lost records.
alter table platform.sync_peer add column pushed_position bigint;
