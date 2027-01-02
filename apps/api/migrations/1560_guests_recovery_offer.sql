-- What was offered to make up for a bad visit, kept with the answer.
alter table guests.feedback
  add column offer_fils bigint,
  add column offer_account_id uuid;
