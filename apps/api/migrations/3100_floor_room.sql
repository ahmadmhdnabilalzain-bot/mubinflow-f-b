-- The real room of an area (size, walls, doors and so on, a drawing to trace) and what a guest can look for in a table.
alter table floor.area
  add column room jsonb not null default '{}',
  add column room_version integer not null default 0;
alter table floor.dining_table add column features text[] not null default '{}';
