-- The restaurant chooses which company carries its email. Which companies there are is a list in the code
-- (platform/mail/companies), so the database no longer names them. What a company asks for is kept as it declares it:
-- plain values to show again, secrets sealed together, and the names of the secrets that are saved.
alter table platform.mail_account drop constraint mail_account_provider_check;
alter table platform.mail_account
  add column fields jsonb not null default '{}',
  add column sealed_fields text,
  add column secret_keys text[] not null default '{}';
