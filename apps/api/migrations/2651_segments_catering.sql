-- Catering: inquiries and events, quotations by version, the plan and the invoices in parts.
create table segments.event (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number integer not null,
  status text not null default 'inquiry' check (status in ('inquiry', 'quoted', 'accepted', 'done', 'cancelled')),
  title text not null,
  client_name text not null,
  phone text,
  email text,
  trn text,
  address text,
  day date not null,
  start_time text,
  place text,
  guests integer not null check (guests > 0),
  note text,
  accepted_version integer,
  created_at timestamptz not null
);
select platform.register_table('segments.event', 'up');
create index on segments.event (branch_id, status, day);

create table segments.quote (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null,
  version integer not null,
  guests integer not null,
  lines jsonb not null,
  deposit_bp integer not null check (deposit_bp between 0 and 10000),
  total_fils bigint not null,
  valid_until date,
  note text,
  created_at timestamptz not null,
  created_by text not null,
  unique (company_id, event_id, version)
);
select platform.register_table('segments.quote', 'up', true);

create table segments.event_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null,
  kind text not null check (kind in ('pick', 'hire')),
  name text not null,
  qty integer not null check (qty > 0),
  supplier text,
  done boolean not null default false,
  position integer not null
);
select platform.register_table('segments.event_item', 'up');
create index on segments.event_item (event_id);

-- Money received for an event, and the tax invoice it got. shares: what of each quoted line the invoice carries.
create table segments.event_invoice (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null,
  kind text not null check (kind in ('deposit', 'progress', 'final')),
  invoice_id uuid not null,
  invoice_number text not null,
  total_fils bigint not null,
  credited_fils bigint not null default 0,
  method text not null,
  shares jsonb not null,
  at timestamptz not null
);
select platform.register_table('segments.event_invoice', 'up');
create index on segments.event_invoice (event_id);
create index on segments.event_invoice (invoice_id);
