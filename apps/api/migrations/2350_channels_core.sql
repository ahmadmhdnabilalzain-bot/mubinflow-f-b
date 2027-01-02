-- Delivery apps, what they pay out, and the restaurant's own drivers.
create schema channels;

-- One outlet of one branch on one app. A cloud kitchen has several on the same app.
create table channels.app (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app text not null,
  name text not null,
  mode text not null check (mode in ('by_hand', 'test', 'connected')),
  store_ref text,
  -- Signs what the app sends. Sealed, never shown again.
  secret_sealed text,
  vat_seller text not null check (vat_seller in ('restaurant', 'app')),
  app_company jsonb,
  rules jsonb not null,
  terms jsonb not null,
  pricing jsonb not null,
  -- Which column of the app's statement file holds what, as somebody matched it once.
  statement_columns jsonb not null default '{}',
  archived_at timestamptz
);
select platform.register_table('channels.app', 'both');
create index on channels.app (company_id, branch_id);

create table channels.menu_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  menu_item_id uuid not null,
  left_out boolean not null default false,
  price_fils integer check (price_fils > 0),
  unique (app_id, menu_item_id)
);
select platform.register_table('channels.menu_item', 'both');

-- Names and numbers an app uses that are not ours, and the dish they mean.
create table channels.item_match (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  external_id text not null,
  external_name text not null,
  menu_item_id uuid,
  unique (app_id, external_id)
);
select platform.register_table('channels.item_match', 'both');

-- Open, busy or closed, as the staff last said. Written by the server in charge of the branch.
create table channels.store (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  state text not null check (state in ('open', 'busy', 'closed')),
  busy_minutes integer
);
select platform.register_table('channels.store', 'up');

-- What an app sent, as it came. Only added. The same message twice has the same id.
create table channels.inbound (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  ref text not null,
  kind text not null check (kind in ('order', 'cancel', 'picked_up', 'refused')),
  content jsonb not null,
  received_at timestamptz not null
);
select platform.register_table('channels.inbound', 'up', true);
create index on channels.inbound (app_id, ref);

-- What became of an app order. Written only by the server in charge of the branch.
create table channels.app_order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  ref text not null,
  code text not null,
  source text not null check (source in ('app', 'hand')),
  state text not null check (state in ('waiting', 'accepted', 'ready', 'handed_over', 'rejected', 'cancelled')),
  order_id uuid,
  order_number integer,
  check_id uuid,
  invoice_id uuid,
  -- Fixed when the order comes in, so that paying it twice is paying it once.
  payment_id uuid not null,
  total_fils integer not null,
  discount_fils integer not null default 0,
  net_fils integer,
  vat_fils integer,
  lines jsonb not null,
  sold jsonb not null default '[]',
  customer_name text,
  phone text,
  address text,
  note text,
  own_delivery boolean not null default false,
  problems text[] not null default '{}',
  reason text,
  placed_at timestamptz not null,
  business_day date not null,
  accepted_at timestamptz,
  ready_at timestamptz,
  closed_at timestamptz
);
select platform.register_table('channels.app_order', 'up');
create index on channels.app_order (company_id, branch_id, state);
create index on channels.app_order (company_id, business_day);
create index on channels.app_order (order_id) where order_id is not null;
create index on channels.app_order (app_id, code);

-- What has to be told to an app. Written where it happens, sent by the cloud.
create table channels.reply (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  kind text not null check (kind in ('accept', 'reject', 'ready', 'availability', 'store', 'menu')),
  ref text,
  content jsonb not null,
  queued_at timestamptz not null,
  sent_at timestamptz,
  attempts integer not null default 0,
  last_error text
);
select platform.register_table('channels.reply', 'up');
create index on channels.reply (app_id, queued_at) where sent_at is null;

-- What an app was last told, and whether it was closed because the branch was out of reach. The cloud's own.
create table channels.app_seen (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  sold_out jsonb not null default '[]',
  cut_off_at timestamptz,
  menu_sent_at timestamptz
);
select platform.register_table('channels.app_seen', 'up');

-- Payouts. Money of the company, so none of it travels to a venue: no column is called branch_id.
create table channels.statement (
  id uuid primary key,
  company_id uuid not null,
  app_id uuid not null references channels.app (id),
  for_branch_id uuid not null,
  file_name text not null,
  paid_on date not null,
  from_day date,
  to_day date,
  net_fils bigint not null,
  received_fils bigint,
  commission_fils bigint not null,
  commission_vat_fils bigint not null,
  booked_at timestamptz,
  booked_by uuid
);
select platform.register_table('channels.statement', 'up');
create index on channels.statement (company_id, paid_on);

create table channels.statement_line (
  id uuid primary key,
  company_id uuid not null,
  statement_id uuid not null references channels.statement (id) on delete cascade,
  position integer not null,
  ref text not null,
  app_order_id uuid,
  -- What of the order this line clears: the money, and the commission agreed to.
  net_fils integer not null,
  fee_fils integer not null,
  fee_vat_fils integer not null
);
select platform.register_table('channels.statement_line', 'up');
create index on channels.statement_line (statement_id);
create index on channels.statement_line (app_order_id);

create table channels.difference (
  id uuid primary key,
  company_id uuid not null,
  statement_id uuid not null references channels.statement (id) on delete cascade,
  kind text not null,
  ref text,
  app_order_id uuid,
  order_day date,
  expected_fils integer not null,
  actual_fils integer not null,
  claim_fils integer not null,
  state text not null default 'open' check (state in ('open', 'paid', 'accepted', 'reversed'))
);
select platform.register_table('channels.difference', 'up');
create index on channels.difference (statement_id);
create index on channels.difference (app_order_id);

-- Own drivers.
create table channels.driver (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  phone text,
  user_id uuid,
  plate text,
  expires jsonb not null default '{}',
  active boolean not null default true
);
select platform.register_table('channels.driver', 'both');
create index on channels.driver (company_id, branch_id);

-- The id comes from the order, so one order is never with two drivers.
create table channels.delivery (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  order_number integer not null,
  driver_id uuid references channels.driver (id),
  state text not null check (state in ('waiting', 'assigned', 'out', 'delivered', 'failed')),
  address text not null,
  customer_name text,
  phone text,
  -- Cash taken at the door and not yet handed in.
  cash_fils integer not null default 0,
  cash_handed_at timestamptz,
  tracking_token text not null,
  assigned_at timestamptz,
  out_at timestamptz,
  delivered_at timestamptz,
  reason text
);
select platform.register_table('channels.delivery', 'up');
create index on channels.delivery (company_id, branch_id, state);
create unique index on channels.delivery (tracking_token);

create table channels.cash_handed (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  driver_id uuid not null references channels.driver (id),
  expected_fils integer not null,
  counted_fils integer not null,
  order_ids uuid[] not null,
  taken_by uuid,
  taken_at timestamptz not null
);
select platform.register_table('channels.cash_handed', 'up', true);
create index on channels.cash_handed (driver_id);
