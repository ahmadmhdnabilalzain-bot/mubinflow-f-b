-- Getting back in: one-time recovery codes, password reset links, and a way to end every session of a person.

-- Sessions signed in before the number went up are over, on every server.
alter table identity.app_user add column session_epoch integer not null default 0;

create table identity.recovery_code (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  -- Keyed with the company's key, so that a server in the venue can check it too.
  code_hash text not null,
  used_at timestamptz,
  deleted_at timestamptz
);
-- Made or used on either side: a code spent at the venue is spent in the cloud.
select platform.register_table('identity.recovery_code', 'both');
create index on identity.recovery_code (company_id, user_id);

-- A link that was sent. It is only good on the server that made it, so it never travels.
create table identity.password_reset (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  token_hash text not null,
  -- The password as it was when the link was asked for. Once it is changed any other way, the link is dead.
  password_mark_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
select platform.register_table('identity.password_reset', 'none');
create index on identity.password_reset (token_hash);
