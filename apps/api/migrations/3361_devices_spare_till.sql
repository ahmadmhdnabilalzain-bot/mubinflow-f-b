-- A phone or tablet standing in for a till, from when it did until the till is back, and what was moved to it.
create table devices.spare (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  device_id uuid not null,
  -- The till it stands in for. Null: an extra till for a busy day.
  from_device uuid,
  from_name text,
  -- What the screen was before: a waiter's screen is one again afterwards. Null: a phone that was set up as nothing.
  was_kind text,
  -- The ids of the printers, drawer and terminal moved to it.
  moved jsonb not null default '[]',
  started_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('devices.spare', 'up');
create unique index on devices.spare (branch_id, from_device) where ended_at is null;
