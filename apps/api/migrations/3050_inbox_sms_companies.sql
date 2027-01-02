-- A venue chooses which company carries its text messages and brings its own account. What each company asks for is
-- declared by its driver, so the account keeps it by name: what is secret sealed, the rest readable.
alter table inbox.account drop constraint account_provider_check;
alter table inbox.account
  add column fields jsonb not null default '{}',
  add column sealed_fields text,
  -- Which secrets are saved, so that a venue server and a screen know without opening them.
  add column secret_keys text[] not null default '{}';
