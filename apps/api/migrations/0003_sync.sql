-- Sync: what two servers of one company need to keep the same records.

-- As before, with the two marks that make it a valid UUID for everything that checks (version 8, made by the application).
create or replace function platform.stable_id(variadic parts text[]) returns uuid language sql immutable as
  $$ select overlay(overlay(md5(array_to_string(parts, '/', '-')) placing '8' from 13) placing 'a' from 17)::uuid $$;

-- On the cloud: one row per venue server. On a venue server: one row for the cloud.
alter table platform.sync_peer
  -- Last entry of our change log that the other side has.
  alter column acked_position type bigint using null,
  add column branch_id uuid,
  add column node_id uuid,
  -- Opens the connection once. Exchanged for a token.
  add column pairing_code_hash text,
  add column pairing_expires_at timestamptz,
  add column paired_at timestamptz,
  -- Venue only: where the cloud is, and our token for it, encrypted.
  add column url text,
  add column token_sealed text,
  -- waiting: code not used yet. copying: first copy under way. live: the venue server is in charge of the branch.
  -- releasing: handing the branch back. replaced: the cloud took over without it, it may only send what it still has.
  add column state text not null default 'waiting'
    check (state in ('waiting', 'copying', 'live', 'releasing', 'replaced')),
  -- Last entry of the other side's change log that we have applied. Saved together with the changes themselves.
  add column received_position bigint,
  -- Venue: how far the first copy has come.
  add column copy_cursor text,
  add column clock_skew_ms bigint,
  add column version text,
  add column last_error text;
create unique index on platform.sync_peer (pairing_code_hash) where pairing_code_hash is not null;
create unique index on platform.sync_peer (token_hash) where token_hash is not null;

drop index platform.change_log_company_id_txid_seq_idx;
alter table platform.change_log drop column txid;
create index on platform.change_log (company_id, seq);
create index on platform.change_log (table_name, row_id);
-- Readers note the last number given out.
grant select on sequence platform.change_log_seq_seq to mubinflow_app;

-- Changes that could not be applied yet, usually because they arrived before a record they refer to.
create table platform.sync_waiting (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  peer_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  change jsonb not null,
  error text not null,
  attempts integer not null default 1,
  created_at timestamptz not null default now()
);
create index on platform.sync_waiting (company_id, id);
alter table platform.sync_waiting enable row level security;
create policy tenant on platform.sync_waiting using (company_id = (select platform.company_id()) or (select platform.is_system()));
grant select, insert, update, delete on platform.sync_waiting to mubinflow_app;

-- Columns only the cloud decides about. A venue server cannot change them, not even through sync.
create table platform.cloud_column (
  table_name text not null,
  column_name text not null,
  primary key (table_name, column_name)
);
grant select on platform.cloud_column to mubinflow_app;
insert into platform.cloud_column values
  ('identity.company', 'status'),
  ('identity.branch', 'run_mode'),
  ('identity.branch', 'node_id');

/*
 Writes the change log and wakes the connection to the other server.

 Entries get their number when they are written but become visible when their transaction ends, so a reader could step
 over a number that is still on its way. Every writer therefore holds a shared lock for its company until it ends. A
 reader notes the last number, lets the writers it sees finish, and then knows that everything up to it is there. The lock
 comes before looking for a server, so a first copy can also tell when no unlogged work is left.
*/
create or replace function platform.log_change() returns trigger language plpgsql security definer
  set search_path = platform, pg_temp as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  company uuid := (rec ->> 'company_id')::uuid;
begin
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

-- The row that already holds the unique values of this one. Only for plain indexes, without conditions or expressions.
create function platform.find_twin(rel regclass, index_name text, data jsonb) returns uuid language plpgsql stable as $$
declare
  same text;
  found_id uuid;
begin
  select string_agg(format('t.%1$I is not distinct from d.%1$I', a.attname), ' and ') into same
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey::smallint[])
    where i.indrelid = rel and c.relname = index_name and i.indexprs is null and i.indpred is null;
  if same is null then
    return null;
  end if;
  execute format('select t.id from %1$s t, jsonb_populate_record(null::%1$s, $1) d where %2$s', rel, same)
    into found_id using data;
  return found_id;
end $$;

/*
 Applies one change from another server. Runs with the rights of the app, so tenant isolation holds.

 The later version wins, and every server decides the same way, so all end up with the same rows whatever the order.
 unsent_after: our own changes after this log entry have not reached the other side. If it changed the same row without
 knowing ours, the losing version is kept for review.
 copying: also takes rows of the same version, which fills columns that did not exist here before an update.

 The same thing created on both sides, such as a dish put into the same section twice: of the two rows, the one with the
 smaller id stays, on every server. Only where nothing refers to the row. Otherwise it waits until a person decides.

 Returns applied, same, kept (ours was newer) or skipped (this server does not know the table).
*/
create function platform.apply_change(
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
    execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) on conflict (id) do update set %3$s',
      rel, cols, sets) using p_data;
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
  return 'applied';
end $$;

-- Which tables refer to which, for copying parents before children and finding the branch of a detail row.
create view platform.sync_reference as
  select cn.nspname || '.' || cc.relname as table_name,
         pn.nspname || '.' || pc.relname as parent_table,
         a.attname::text as column_name
  from pg_constraint k
  join pg_class cc on cc.oid = k.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
  join pg_class pc on pc.oid = k.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
  where k.contype = 'f' and array_length(k.conkey, 1) = 1;
create view platform.sync_table as
  select r.table_name, r.sync, r.append_only,
         exists (select 1 from pg_attribute a where a.attrelid = r.table_name::regclass and a.attname = 'branch_id' and not a.attisdropped) as has_branch
  from platform.table_registry r;
grant select on platform.sync_reference, platform.sync_table to mubinflow_app;
