-- A record written here in the same instant that an older version of it arrives: it could not be seen yet when the versions
-- were compared, and the older one was written over it. Now storing compares once more.
create or replace function platform.apply_change(
  p_table text, p_op text, p_row uuid, p_version bigint, p_node uuid, p_data jsonb,
  p_unsent_after bigint default null, p_copying boolean default false
) returns text language plpgsql as $$
declare
  reg platform.table_registry;
  rel regclass;
  current_row jsonb;
  ours boolean;
  cols text;
  sets text;
  violated text;
  twin uuid;
  written integer := 1;
  meta constant text[] := '{created_at,updated_at,row_version,row_node}';
begin
  select * into reg from platform.table_registry where table_name = p_table;
  if reg.table_name is null or reg.sync = 'none' then
    return 'skipped';
  end if;
  rel := p_table::regclass;

  if not (reg.append_only and p_op <> 'DELETE') then
    execute format('select to_jsonb(t) from %s t where id = $1 for update', rel) into current_row using p_row;
  end if;

  if p_op = 'DELETE' then
    if current_row is null then
      return 'same';
    elsif (current_row ->> 'row_version')::bigint > p_version then
      return 'kept';
    end if;
    execute format('delete from %s where id = $1', rel) using p_row;
    return 'applied';
  end if;

  select string_agg(format('%I', attname), ', '),
         string_agg(format('%1$I = excluded.%1$I', attname), ', ') filter (
           where attname <> 'id' and not exists (
             select 1 from platform.cloud_column c
             where c.table_name = p_table and c.column_name = attname
               and (select kind from platform.node) = 'cloud'))
    into cols, sets
    from pg_attribute
    where attrelid = rel and attnum > 0 and not attisdropped and attgenerated = '' and p_data ? attname::text;

  if reg.append_only then
    execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) on conflict (id) do nothing',
      rel, cols) using p_data;
    return case when found then 'applied' else 'same' end;
  end if;

  if current_row is not null then
    ours := ((current_row ->> 'row_version')::bigint, coalesce(current_row ->> 'row_node', ''))
      > (p_version, coalesce(p_node::text, ''));
    if (current_row - meta) <> (p_data - meta) and coalesce(current_row ->> 'row_node', '') <> coalesce(p_node::text, '')
      and (ours or exists (
        select 1 from platform.change_log l
        where l.table_name = p_table and l.row_id = p_row and l.origin_node = platform.node_id()
          and l.seq > p_unsent_after))
    then
      insert into platform.sync_conflict (company_id, table_name, row_id, kept, dropped, reason)
      values ((p_data ->> 'company_id')::uuid, p_table, p_row,
        case when ours then current_row else p_data end, case when ours then p_data else current_row end, 'both_changed');
    end if;
    if ours then
      return 'kept';
    elsif not p_copying and (current_row ->> 'row_version')::bigint = p_version
      and current_row ->> 'row_node' is not distinct from p_node::text then
      return 'same';
    end if;
  end if;

  begin
    execute format('insert into %1$s as here (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) on conflict (id) do update set %3$s
        where (here.row_version, coalesce(here.row_node::text, '''')) <= (excluded.row_version, coalesce(excluded.row_node::text, ''''))',
      rel, cols, sets) using p_data;
    get diagnostics written = row_count;
  exception when unique_violation then
    get stacked diagnostics violated = constraint_name;
    twin := platform.find_twin(rel, violated, p_data);
    if twin is null or exists (select 1 from platform.sync_reference where parent_table = p_table) then
      raise;
    elsif twin < p_row then
      return 'kept';
    end if;
    execute format('delete from %s where id = $1', rel) using twin;
    execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) on conflict (id) do update set %3$s',
      rel, cols, sets) using p_data;
  end;
  if written = 0 then
    -- It is there now, so it is compared like any other.
    return platform.apply_change(p_table, p_op, p_row, p_version, p_node, p_data, p_unsent_after, p_copying);
  end if;
  return 'applied';
end $$;
