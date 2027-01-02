-- What somebody asked for on the sign-up page, until the code sent to the number shows it is theirs. Kept on the server
-- that took the request only: codes are not for copying around.
create table guests.join_request (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  phone_hash text not null,
  channels text[] not null,
  language text not null,
  code_hash text not null,
  sent_at timestamptz not null,
  tries integer not null default 0,
  confirmed_at timestamptz
);
select platform.register_table('guests.join_request', 'none');
create index on guests.join_request (company_id, phone_hash, sent_at);
