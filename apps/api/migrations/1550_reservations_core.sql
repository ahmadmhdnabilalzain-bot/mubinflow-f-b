-- Reservations, walk-ins and the waiting list of a branch.
create schema reservations;

-- One set of booking rules per branch. The public booking page finds its company here.
create table reservations.rules (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  rules jsonb not null,
  unique (company_id, branch_id)
);
select platform.register_table('reservations.rules', 'both');
create index on reservations.rules (branch_id);

create table reservations.reservation (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  starts_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes > 0),
  party_size integer not null check (party_size > 0),
  table_ids uuid[] not null default '{}',
  status text not null check (status in ('waiting', 'ready', 'booked', 'arrived', 'seated', 'left', 'cancelled', 'no_show')),
  source text not null check (source in ('staff', 'phone', 'whatsapp', 'web', 'walk_in', 'partner')),
  name text not null,
  phone text,
  language text not null default 'en' check (language in ('en', 'ar')),
  guest_id uuid,
  notes text,
  occasion text check (occasion in ('birthday', 'anniversary', 'business', 'other')),
  high_chairs integer not null default 0,
  seating text not null default 'any' check (seating in ('any', 'indoor', 'outdoor')),
  smoking boolean not null default false,
  marketing_consent boolean not null default false,
  deposit_fils bigint not null default 0,
  no_show_fee_fils bigint not null default 0,
  overbooked boolean not null default false,
  late_minutes integer,
  quoted_minutes integer,
  -- When the guest was last given this time. Reminders whose moment had passed by then are not sent.
  time_given_at timestamptz not null,
  -- The secret in the guest's own link. Kept here so the link opens on whichever server the guest reaches.
  link_key text not null,
  -- Given by the booking page, so a double tap books once.
  request_key uuid,
  order_id uuid,
  cancel_reason text,
  arrived_at timestamptz,
  seated_at timestamptz,
  left_at timestamptz,
  cancelled_at timestamptz,
  unique (company_id, request_key)
);
select platform.register_table('reservations.reservation', 'both');
create index on reservations.reservation (company_id, branch_id, business_day);
create index on reservations.reservation (company_id, branch_id, starts_at)
  where status in ('waiting', 'ready', 'booked', 'arrived', 'seated');
create index on reservations.reservation (company_id, guest_id) where guest_id is not null;

-- Tables an order is sitting at, learnt from ordering's events, so they are not offered to somebody else.
create table reservations.occupancy (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  table_ids uuid[] not null default '{}',
  covers integer,
  opened_at timestamptz not null,
  closed_at timestamptz,
  unique (company_id, order_id)
);
select platform.register_table('reservations.occupancy', 'up');
create index on reservations.occupancy (company_id, branch_id) where closed_at is null;

-- Reminders that went out. Apart from the booking, because the cloud sends them while the venue may be offline and
-- changing the same booking.
create table reservations.reminder (
  id uuid primary key,
  company_id uuid not null,
  reservation_id uuid not null references reservations.reservation (id),
  starts_at timestamptz not null,
  hours_before integer not null,
  unique (company_id, reservation_id, starts_at, hours_before)
);
select platform.register_table('reservations.reminder', 'none');
