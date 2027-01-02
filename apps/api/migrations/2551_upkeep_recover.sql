-- After the cloud was put back from a backup, a venue server knows more than the cloud. The cloud then asks the venue to
-- send everything it holds. Set on the cloud; cleared once the venue has done it.
alter table platform.sync_peer add column recover_id uuid;
-- Venue only: how far the cloud has confirmed our changes. A cloud that knows less than this has lost records.
alter table platform.sync_peer add column pushed_position bigint;
