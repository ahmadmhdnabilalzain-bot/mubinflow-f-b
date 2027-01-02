-- The guest's own sign-in with a venue company. Only the cloud has it: guests arrive there, and it holds secrets.
create schema guestaccount;

-- A code sent to a number. Kept for an hour's counting, used once.
create table guestaccount.code (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  phone_hash text not null,
  phone_sealed text not null,
  language text not null check (language in ('en', 'ar')),
  code_hash text not null,
  sent_at timestamptz not null,
  tries integer not null default 0,
  used_at timestamptz
);
create index on guestaccount.code (company_id, phone_hash, sent_at);
create index on guestaccount.code (company_id, branch_id, sent_at);
select platform.register_table('guestaccount.code', 'none');

create table guestaccount.session (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  -- The number that was proved. Once the profile no longer has it, the sign-in is over.
  phone_hash text not null,
  phone_sealed text not null,
  secret_hash text not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index on guestaccount.session (company_id, phone_hash) where revoked_at is null;
select platform.register_table('guestaccount.session', 'none');
