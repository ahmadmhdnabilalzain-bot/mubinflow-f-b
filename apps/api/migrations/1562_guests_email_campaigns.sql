-- An email is claimed before it is sent, so that it leaves once.
alter table guests.campaign_message drop constraint campaign_message_status_check;
alter table guests.campaign_message add constraint campaign_message_status_check
  check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled'));
alter table guests.campaign_message add column claimed_at timestamptz;
