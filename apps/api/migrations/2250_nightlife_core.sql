-- Bars, lounges and nightclubs: nights, the door, VIP tables, bar tabs, shisha, bottles, cloakroom and comps.
-- Everything happens in one branch, and a venue with its own server does it without internet.
create schema nightlife;

create table nightlife.event (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  name text not null,
  name_ar text,
  doors_at text not null,
  capacity integer not null check (capacity > 0),
  entertainment boolean not null,
  special boolean not null,
  ticketed boolean not null,
  cover_fils bigint not null check (cover_fils >= 0),
  credit_fils bigint not null check (credit_fils >= 0),
  fee_fils bigint not null default 0,
  promo_fils bigint not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
  created_at timestamptz not null
);
select platform.register_table('nightlife.event', 'up');

create table nightlife.promoter (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  kind text not null check (kind in ('promoter', 'host')),
  per_guest_fils bigint not null default 0,
  spend_bp integer not null default 0 check (spend_bp between 0 and 10000),
  active boolean not null default true
);
select platform.register_table('nightlife.promoter', 'up');

create table nightlife.list_entry (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  kind text not null check (kind in ('guest', 'ticket')),
  name text not null,
  phone text,
  plus_ones integer not null default 0 check (plus_ones >= 0),
  promoter_id uuid references nightlife.promoter (id),
  cutoff_at timestamptz,
  note text,
  pays_cover boolean not null default false,
  status text not null default 'listed' check (status in ('listed', 'cancelled')),
  created_at timestamptz not null
);
select platform.register_table('nightlife.list_entry', 'up');

create table nightlife.door_bill (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  entry_id uuid references nightlife.list_entry (id),
  kind text not null check (kind in ('cover', 'ticket')),
  order_id uuid not null,
  check_id uuid not null,
  name text not null,
  people integer not null,
  amount_fils bigint not null,
  paid_at timestamptz,
  created_at timestamptz not null
);
select platform.register_table('nightlife.door_bill', 'up');

create table nightlife.admission (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  entry_id uuid references nightlife.list_entry (id),
  direction text not null check (direction in ('in', 'out')),
  people integer not null check (people > 0),
  reentry boolean not null default false,
  wristband text,
  credit_fils bigint not null default 0,
  door_bill_id uuid references nightlife.door_bill (id),
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('nightlife.admission', 'up', true);

create table nightlife.refusal (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  entry_id uuid references nightlife.list_entry (id),
  name text,
  people integer not null check (people > 0),
  reason text not null,
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('nightlife.refusal', 'up', true);

create table nightlife.credit_use (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  wristband text not null,
  order_id uuid not null,
  amount_fils bigint not null check (amount_fils > 0),
  at timestamptz not null
);
select platform.register_table('nightlife.credit_use', 'up', true);

create table nightlife.table_price (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  table_id uuid not null,
  min_spend_fils bigint not null check (min_spend_fils >= 0),
  per_person boolean not null default false,
  unique (company_id, event_id, table_id)
);
select platform.register_table('nightlife.table_price', 'up');

create table nightlife.vip_booking (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  table_id uuid not null,
  name text not null,
  phone text,
  covers integer not null check (covers > 0),
  promoter_id uuid references nightlife.promoter (id),
  min_spend_fils bigint not null,
  status text not null default 'booked' check (status in ('booked', 'seated', 'closed', 'cancelled')),
  order_id uuid,
  shortfall text not null default 'none' check (shortfall in ('none', 'charged', 'waived')),
  created_at timestamptz not null
);
select platform.register_table('nightlife.vip_booking', 'up');

create table nightlife.tab (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  name text not null,
  status text not null default 'open' check (status in ('open', 'closed', 'walked_out')),
  hold_fils bigint not null default 0,
  hold_ref text,
  hold_provider text,
  hold_state text not null default 'none' check (hold_state in ('none', 'held', 'captured', 'released')),
  walkout_fils bigint not null default 0,
  opened_at timestamptz not null
);
select platform.register_table('nightlife.tab', 'up');

create table nightlife.shisha_session (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  label text not null,
  order_id uuid,
  flavour text not null,
  seats integer not null check (seats > 0),
  started_at timestamptz not null,
  ends_by timestamptz not null,
  coal_every_minutes integer not null,
  next_coal_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('nightlife.shisha_session', 'up');

create table nightlife.coal_round (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  session_id uuid not null references nightlife.shisha_session (id),
  at timestamptz not null,
  by_name text not null
);
select platform.register_table('nightlife.coal_round', 'up', true);

create table nightlife.bottle (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  guest_name text not null,
  phone text,
  item_name text not null,
  level_pct integer not null check (level_pct between 1 and 100),
  place text,
  stored_at timestamptz not null,
  expires_on date not null,
  state text not null default 'stored' check (state in ('stored', 'returned', 'discarded')),
  closed_at timestamptz
);
select platform.register_table('nightlife.bottle', 'up');

create table nightlife.cloak (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  number integer not null,
  items integer not null check (items > 0),
  note text,
  wristband text,
  out_at timestamptz not null,
  returned_at timestamptz
);
select platform.register_table('nightlife.cloak', 'up');

create table nightlife.lost_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  description text not null,
  place text,
  found_at timestamptz not null,
  state text not null default 'held' check (state in ('held', 'returned', 'discarded')),
  claimed_by text,
  closed_at timestamptz
);
select platform.register_table('nightlife.lost_item', 'up');

create table nightlife.comp (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  kind text not null check (kind in ('comp', 'token')),
  order_id uuid,
  line_id uuid,
  value_fils bigint not null default 0,
  user_id uuid,
  user_name text not null,
  token_code text,
  redeemed_at timestamptz,
  note text,
  at timestamptz not null
);
select platform.register_table('nightlife.comp', 'up');

create table nightlife.night_sale (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  document_id uuid not null,
  net_fils bigint not null,
  unique (company_id, document_id)
);
select platform.register_table('nightlife.night_sale', 'up', true);

create index on nightlife.event (company_id, branch_id, business_date);
create index on nightlife.list_entry (company_id, event_id);
create index on nightlife.door_bill (company_id, event_id);
create index on nightlife.door_bill (company_id, check_id);
create index on nightlife.admission (company_id, event_id);
create index on nightlife.refusal (company_id, event_id);
create index on nightlife.credit_use (company_id, event_id, wristband);
create index on nightlife.vip_booking (company_id, event_id);
create index on nightlife.tab (company_id, branch_id) where status <> 'closed';
create index on nightlife.tab (company_id, order_id);
create index on nightlife.shisha_session (company_id, branch_id) where ended_at is null;
create index on nightlife.coal_round (company_id, session_id);
create index on nightlife.bottle (company_id, branch_id, state);
create index on nightlife.cloak (company_id, branch_id, business_date);
create index on nightlife.comp (company_id, branch_id, business_date, user_id);
create index on nightlife.night_sale (company_id, branch_id, business_date);
