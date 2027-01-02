-- Guests who asked to be told when a table frees up at a time that was full.
create table reservations.wanted (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  wanted_time text not null,
  party_size integer not null check (party_size > 0),
  name text not null,
  phone text not null,
  language text not null check (language in ('en', 'ar')),
  -- When they were told. Once: the next opening goes to those not told yet.
  told_at timestamptz,
  created_at timestamptz not null default now()
);
select platform.register_table('reservations.wanted', 'both');
create index on reservations.wanted (company_id, branch_id, business_day) where told_at is null;
