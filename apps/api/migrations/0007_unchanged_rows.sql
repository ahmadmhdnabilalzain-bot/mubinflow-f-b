-- Writing a record again without changing it is not a change. It used to get a new version and travel to the other server,
-- where it won over what somebody had really changed there in the meantime.
create or replace function platform.stamp_row() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sync_apply', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new *= old then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.row_version := greatest(old.row_version + 1, platform.clock_us());
    new.updated_at := now();
  else
    new.row_version := platform.clock_us();
  end if;
  new.row_node := platform.node_id();
  return new;
end $$;

create or replace function platform.log_change() returns trigger language plpgsql security definer
  set search_path = platform, pg_temp as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  company uuid := (rec ->> 'company_id')::uuid;
begin
  if tg_op = 'UPDATE' and new *= old then
    return null;
  end if;
  perform pg_advisory_xact_lock_shared(727010, hashtext(company::text));
  if exists (select 1 from platform.sync_peer p where p.company_id = company and p.revoked_at is null and p.state not in ('waiting', 'replaced'))
    -- A venue server has one peer. What came from there need not be written down for going back.
    and not (coalesce(current_setting('app.sync_origin', true), '') <> '' and (select kind from platform.node) = 'venue')
  then
    insert into platform.change_log (company_id, branch_id, table_name, row_id, op, row_version, origin_node, data)
    values (
      company,
      (rec ->> 'branch_id')::uuid,
      tg_table_schema || '.' || tg_table_name,
      (rec ->> 'id')::uuid,
      tg_op,
      (rec ->> 'row_version')::bigint,
      coalesce(nullif(current_setting('app.sync_origin', true), '')::uuid, platform.node_id()),
      case when tg_op = 'DELETE' then null else rec end
    );
    perform pg_notify('mf_sync', company::text);
  end if;
  return null;
end $$;
