-- The marketing assistant: what the owner asked for, whom they approved, and a few left unwritten on purpose so that
-- what a message brought back can be counted against people who got nothing.
alter table guests.campaign add column goal text;
alter table guests.campaign add column guest_ids uuid[];
alter table guests.campaign add column holdout_percent smallint not null default 0
  check (holdout_percent between 0 and 50);

alter table guests.campaign_message drop constraint campaign_message_status_check;
alter table guests.campaign_message add constraint campaign_message_status_check
  check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled', 'held'));
