-- Who took over which broken till, and when: a second take-over of the same one soon after needs a manager.
create table devices.take_over (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  from_device uuid not null,
  from_name text not null,
  to_device uuid not null,
  at timestamptz not null
);
select platform.register_table('devices.take_over', 'up', true);
create index on devices.take_over (branch_id, at);
