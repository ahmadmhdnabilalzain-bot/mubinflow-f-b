-- Private files that not every colleague may open, such as passport scans and medical notes. Empty: everybody of the
-- company who is signed in and was given the address. Files with a permission are never handed to a venue server.
alter table platform.file add column permission text;

-- Once protected, always protected. Also against a venue server that was tampered with and sends the record again.
create function platform.keep_file_protected() returns trigger language plpgsql as $$
begin
  if old.permission is not null then
    new.permission := old.permission;
    new.is_public := false;
  end if;
  return new;
end $$;
create trigger aa_keep_protected before update on platform.file
  for each row execute function platform.keep_file_protected();
