-- An office round (E53): one link collects what colleagues want, for one pick-up time.

create table ordering.round (
  -- The host's own id, so that pressing Start again is the same round.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  host_name text not null,
  host_phone text not null,
  pickup_at timestamptz not null,
  -- Nobody joins after this.
  closes_at timestamptz not null,
  pays text not null check (pays in ('each', 'host')),
  language text not null check (language in ('en', 'ar')),
  -- Where the host pays for all: the one order made of the picks.
  order_id uuid,
  created_at timestamptz not null
);
select platform.register_table('ordering.round', 'both');
create index on ordering.round (company_id, branch_id);

-- What one person wants. Where each pays their own it is an order of its own.
create table ordering.round_pick (
  -- The phone's own id for this choice.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  round_id uuid not null,
  name text not null,
  lines jsonb not null,
  order_id uuid,
  at timestamptz not null
);
select platform.register_table('ordering.round_pick', 'both');
create index on ordering.round_pick (company_id, round_id);
