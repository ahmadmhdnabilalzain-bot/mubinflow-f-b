alter table channels.driver add column pay_per_trip_fils integer not null default 0;
alter table channels.driver add column pay_per_hour_fils integer not null default 0;

-- Who took it at the door, and a picture.
alter table channels.delivery add column proof_name text;
alter table channels.delivery add column proof_file_id uuid;

-- Change given to a driver from a drawer (positive) and given back (negative). Only added.
create table channels.driver_float (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  driver_id uuid not null references channels.driver (id),
  amount_fils integer not null,
  taken_by uuid,
  at timestamptz not null
);
select platform.register_table('channels.driver_float', 'up', true);
create index on channels.driver_float (driver_id);

-- When a driver was on duty.
create table channels.driver_duty (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  driver_id uuid not null references channels.driver (id),
  started_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('channels.driver_duty', 'up');
create index on channels.driver_duty (driver_id, started_at);
