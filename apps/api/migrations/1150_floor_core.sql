-- Floor: areas and tables of a branch. Every table has a code that is printed as a QR.
create schema floor;

create table floor.area (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  name_ar text,
  smoking boolean not null default false,
  outdoor boolean not null default false,
  position integer not null default 0,
  archived_at timestamptz
);
select platform.register_table('floor.area', 'both');
create index on floor.area (company_id, branch_id);

create table floor.dining_table (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  area_id uuid not null references floor.area (id),
  name text not null,
  seats integer not null default 4 check (seats > 0),
  min_seats integer not null default 1,
  kind text not null default 'table' check (kind in ('table', 'bar_seat', 'vip', 'sunbed', 'room')),
  combines_with uuid[] not null default '{}',
  -- Random part of the address in the printed QR. A new one makes old prints useless.
  qr_token text not null unique,
  shape text not null default 'square' check (shape in ('square', 'round', 'rectangle')),
  -- Place on the floor plan, in centimetres.
  x integer not null default 0,
  y integer not null default 0,
  width integer not null default 90,
  height integer not null default 90,
  rotation integer not null default 0,
  archived_at timestamptz
);
select platform.register_table('floor.dining_table', 'both');
create index on floor.dining_table (company_id, branch_id);
create unique index on floor.dining_table (branch_id, name) where archived_at is null;
