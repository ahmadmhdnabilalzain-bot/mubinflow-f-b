-- Every card machine maker is a file in the bridge now, so the database no longer lists them.
alter table devices.peripheral drop constraint peripheral_provider_check;
alter table devices.peripheral
  add constraint peripheral_provider_check check (provider ~ '^[a-z0-9_]{2,30}$');
-- What the venue typed in from its own account with the maker or its bank. Secret values are sealed.
alter table devices.peripheral add column fields jsonb not null default '{}';
-- The maker's own practice account: no money moves.
alter table devices.peripheral add column test_mode boolean not null default false;
