-- Screens in the venue that show the menu, paired like any other device.
alter table identity.device drop constraint device_kind_check;
alter table identity.device add constraint device_kind_check
  check (kind in ('till', 'waiter', 'kitchen', 'customer_display', 'door', 'bridge', 'menu_board'));

create table devices.menu_board (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  channel text not null check (channel in ('waiter', 'takeaway')),
  -- Menu sections shown, in the menu's own order. Empty: everything on sale.
  section_ids uuid[] not null default '{}',
  orientation text not null check (orientation in ('landscape', 'portrait')),
  language text not null check (language in ('en', 'ar', 'side', 'turns')),
  page_seconds integer not null check (page_seconds between 5 and 120),
  pictures boolean not null default true
);
select platform.register_table('devices.menu_board', 'both');

-- The screens of a board, side by side in this order. A screen shows one board.
create table devices.menu_board_screen (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  board_id uuid not null references devices.menu_board (id) on delete cascade,
  device_id uuid not null,
  position integer not null check (position between 0 and 7),
  unique (company_id, branch_id, device_id)
);
select platform.register_table('devices.menu_board_screen', 'both');
