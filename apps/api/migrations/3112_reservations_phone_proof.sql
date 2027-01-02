-- Anybody can type any number on the booking page. The codes that show a number is held, kept only where they were sent.
create table reservations.phone_code (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  phone_hash text not null,
  code_hash text not null,
  sent_at timestamptz not null,
  tries integer not null default 0,
  confirmed_at timestamptz
);
select platform.register_table('reservations.phone_code', 'none');
create index on reservations.phone_code (company_id, phone_hash, sent_at);

-- Which address an online booking came from, as a keyed hash, and whether its number was shown to be the guest's.
alter table reservations.reservation add column made_from text;
alter table reservations.reservation add column phone_proven boolean not null default true;
