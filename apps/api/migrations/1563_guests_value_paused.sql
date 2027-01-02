-- A paused pass and one a card company is taking the money back for are two things: resuming must end only the first.
alter table guests.value_account add column paused boolean not null default false;
update guests.value_account set paused = true, held = false
  where id in (select account_id from guests.subscription where status = 'paused');
