-- Cards and wristbands people sign in with on a till. Only a fingerprint of the code is kept, made with the
-- company's key, so that a server in the venue can check it too.
create table identity.sign_in_card (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  code_hash text not null,
  label text not null,
  deleted_at timestamptz
);
select platform.register_table('identity.sign_in_card', 'both');
create index on identity.sign_in_card (company_id, code_hash);
create index on identity.sign_in_card (company_id, user_id);
