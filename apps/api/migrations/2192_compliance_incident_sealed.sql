-- Illness details and phone numbers of incidents, encrypted with the company's key like allergies. The plain columns
-- stay for what was written before this and are not written any more.
alter table compliance.incident
  alter column summary drop not null,
  add column summary_sealed text,
  add column guest_phone_sealed text,
  add column facts_sealed text;
alter table compliance.incident_note
  alter column text drop not null,
  add column text_sealed text;
