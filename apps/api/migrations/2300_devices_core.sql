-- Devices: printers, card terminals and scales, what is printed where, the jobs for the bridge, and the customer screen.
create schema devices;

create table devices.peripheral (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('printer', 'terminal', 'scale')),
  name text not null,
  connection text not null check (connection in ('network', 'usb', 'serial', 'system', 'test')),
  address text not null default '',
  -- The paired device that reaches it. Empty: any bridge of the branch.
  bridge_id uuid,
  width_dots integer not null default 576 check (width_dots in (384, 576)),
  cuts boolean not null default true,
  drawer boolean not null default false,
  spare_id uuid references devices.peripheral (id),
  till_id uuid,
  provider text check (provider in ('test', 'ngenius')),
  -- What it prints, as a list of routes. See PrintRoute in the contract.
  routes jsonb not null default '[]',
  status text not null default 'unknown'
    check (status in ('unknown', 'ok', 'paper_low', 'no_paper', 'cover_open', 'offline')),
  status_at timestamptz,
  last_printed_at timestamptz,
  archived_at timestamptz,
  check (spare_id is distinct from id)
);
select platform.register_table('devices.peripheral', 'up');
create index on devices.peripheral (company_id, branch_id);

-- Everything a bridge has to do. A job is taken by one bridge and reported once.
create table devices.job (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  peripheral_id uuid references devices.peripheral (id),
  kind text not null check (
    kind in ('ticket', 'receipt', 'report', 'label', 'test', 'drawer', 'terminal_sale', 'terminal_cancel',
             'terminal_inquiry', 'weigh')
  ),
  -- What it came from, so that the same thing is never queued twice, however often an event is handled.
  source_key text,
  title text not null,
  -- The paper as rows. Rendered to printer bytes when a bridge takes it.
  doc jsonb,
  -- The ticket, invoice, credit note or payment attempt it is about.
  ref_id uuid,
  amount_fils integer,
  copy boolean not null default false,
  state text not null default 'waiting'
    check (state in ('waiting', 'sending', 'done', 'failed', 'unsure', 'cancelled')),
  error text,
  -- A card terminal's answer.
  outcome text check (outcome in ('approved', 'declined', 'cancelled')),
  grams integer,
  -- Goes up each time the job is queued again, so a bridge can tell a new try from one it already made.
  attempt integer not null default 1,
  slip text,
  -- Printers that already failed to print this, so that a spare is tried once.
  tried uuid[] not null default '{}',
  queued_at timestamptz not null,
  claimed_by uuid,
  claimed_at timestamptz,
  finished_at timestamptz,
  dismissed_at timestamptz,
  unique (branch_id, source_key)
);
select platform.register_table('devices.job', 'up');
create index on devices.job (company_id, branch_id, state);
create index on devices.job (company_id, branch_id, queued_at desc);
create index on devices.job (ref_id) where ref_id is not null;

-- What is known about a bridge beyond its pairing. The id is the paired device's.
create table devices.bridge (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  label text,
  version text,
  host text,
  platform text,
  found jsonb not null default '[]',
  seen_at timestamptz
);
select platform.register_table('devices.bridge', 'up');

-- What a till's customer screen shows right now. The id is the till's device id. Only of interest where it was written.
create table devices.display (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  snapshot jsonb not null
);
select platform.register_table('devices.display', 'none');
