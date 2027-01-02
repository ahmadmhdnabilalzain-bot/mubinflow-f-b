create schema integrations;

-- Keys for other people's software. Made and checked in the cloud only, so they never travel to a venue.
create table integrations.api_key (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  -- The first characters, to tell keys apart on the screen.
  hint text not null,
  key_hash text not null unique,
  scopes text[] not null,
  sandbox boolean not null default false,
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  made_at timestamptz not null,
  made_by text not null
);
select platform.register_table('integrations.api_key', 'none');

-- Orders a key has put in, by the caller's own number: sending one again gives the first back.
create table integrations.api_order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  key_id uuid not null,
  reference text not null,
  order_id uuid,
  -- A sandbox order exists nowhere but here.
  pretend jsonb,
  made_at timestamptz not null,
  unique (key_id, reference)
);
select platform.register_table('integrations.api_order', 'none');

-- Addresses that are told what happens. Set in the cloud; a venue reads the ones of its branch and sends its own news.
create table integrations.webhook (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  url text not null,
  events text[] not null,
  secret_sealed text not null,
  active boolean not null default true,
  removed_at timestamptz
);
select platform.register_table('integrations.webhook', 'both');

-- What is to be sent, and what came of it. Each server keeps its own.
create table integrations.delivery (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  webhook_id uuid not null,
  -- The event it came from: the same news is queued once however often it is handled.
  source_id uuid not null,
  event text not null,
  body jsonb not null,
  state text not null default 'waiting' check (state in ('waiting', 'delivered', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  response_code integer,
  queued_at timestamptz not null,
  unique (webhook_id, source_id)
);
select platform.register_table('integrations.delivery', 'none');
create index on integrations.delivery (next_attempt_at) where state = 'waiting';
