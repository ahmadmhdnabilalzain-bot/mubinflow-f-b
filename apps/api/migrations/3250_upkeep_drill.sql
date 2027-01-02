-- Restore drills are reported like backups and updates.
alter table upkeep.run drop constraint run_kind_check;
alter table upkeep.run add constraint run_kind_check
  check (kind in ('backup', 'restore_test', 'copy', 'update', 'certificate', 'drill'));
