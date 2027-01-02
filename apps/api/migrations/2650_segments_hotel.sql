-- Packs for special venues. Hotel outlet and beach club.
create schema segments;

create table segments.package (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  code text not null,
  name text not null,
  name_ar text,
  per_person_fils integer not null check (per_person_fils > 0),
  active boolean not null default true,
  unique (company_id, branch_id, code)
);
select platform.register_table('segments.package', 'both');

-- What went, or has to go, to a room of the hotel.
create table segments.room_posting (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('charge', 'reversal', 'package')),
  room text not null,
  guest_name text not null,
  package_code text,
  check_id uuid not null,
  payment_id uuid not null,
  amount_fils integer not null,
  business_day date not null,
  at timestamptz not null,
  state text not null check (state in ('waiting', 'sent', 'failed', 'by_hand')),
  reference text,
  problem text,
  unique (company_id, payment_id, kind)
);
select platform.register_table('segments.room_posting', 'up');
create index on segments.room_posting (branch_id, business_day);
create index on segments.room_posting (check_id);

-- A sunbed or cabana on the map of a beach club or pool.
create table segments.spot (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  kind text not null check (kind in ('sunbed', 'cabana', 'daybed')),
  zone text,
  col integer not null,
  row integer not null,
  menu_item_id uuid not null,
  active boolean not null default true
);
select platform.register_table('segments.spot', 'both');

-- A sunbed booked for a day, or a day pass without one (no spot).
create table segments.spot_booking (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  spot_id uuid,
  day date not null,
  name text not null,
  phone text,
  persons integer not null check (persons > 0),
  status text not null default 'booked' check (status in ('booked', 'arrived', 'cancelled')),
  paid boolean not null default false,
  order_id uuid not null,
  check_id uuid not null,
  created_at timestamptz not null
);
select platform.register_table('segments.spot_booking', 'up');
create unique index on segments.spot_booking (company_id, spot_id, day) where status <> 'cancelled';
create index on segments.spot_booking (branch_id, day);
create index on segments.spot_booking (order_id);
