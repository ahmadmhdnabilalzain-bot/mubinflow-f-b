-- Platform: tenant isolation, sync change log, events, audit, files, notifications.
create schema platform;

-- Who this installation is: the cloud, or a server inside a venue.
create table platform.node (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'cloud' check (kind in ('cloud', 'venue')),
  company_id uuid,
  singleton boolean not null default true unique check (singleton)
);
insert into platform.node default values;

create function platform.node_id() returns uuid language sql stable security definer
  set search_path = platform as $$ select id from platform.node $$;

create function platform.company_id() returns uuid language sql stable as
  $$ select nullif(current_setting('app.company_id', true), '')::uuid $$;

create function platform.is_system() returns boolean language sql stable as
  $$ select coalesce(current_setting('app.system', true), '') = 'on' $$;

-- Same inputs give the same id on every node. Use for rows that must exist once, such as one setting per key.
create function platform.stable_id(variadic parts text[]) returns uuid language sql immutable as
  $$ select md5(array_to_string(parts, '/', '-'))::uuid $$;

create function platform.clock_us() returns bigint language sql volatile as
  $$ select (extract(epoch from clock_timestamp()) * 1000000)::bigint $$;

-- Other installations that receive this company's changes. No peer, no change log: cloud-only companies pay nothing.
create table platform.sync_peer (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (kind in ('cloud', 'venue')),
  name text not null,
  token_hash text,
  acked_position text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index on platform.sync_peer (company_id) where revoked_at is null;

create table platform.change_log (
  seq bigint generated always as identity primary key,
  txid xid8 not null default pg_current_xact_id(),
  company_id uuid not null,
  branch_id uuid,
  table_name text not null,
  row_id uuid not null,
  op text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  row_version bigint not null,
  origin_node uuid not null,
  data jsonb,
  logged_at timestamptz not null default now()
);
create index on platform.change_log (company_id, txid, seq);

create table platform.sync_conflict (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  kept jsonb,
  dropped jsonb,
  reason text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table platform.table_registry (
  table_name text primary key,
  sync text not null check (sync in ('none', 'up', 'both')),
  append_only boolean not null
);

create function platform.stamp_row() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sync_apply', true), '') = 'on' then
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

create function platform.log_change() returns trigger language plpgsql security definer
  set search_path = platform, pg_temp as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  company uuid := (rec ->> 'company_id')::uuid;
begin
  if exists (select 1 from platform.sync_peer p where p.company_id = company and p.revoked_at is null) then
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
  end if;
  return null;
end $$;

create function platform.refuse_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only: add a correcting row instead', tg_table_schema || '.' || tg_table_name
    using errcode = 'integrity_constraint_violation';
end $$;

-- Every company-owned table must be registered. It adds the standard columns, tenant isolation, sync and permissions.
--   sync: 'both' = edited in the cloud and in venues; 'up' = created where the sale happens, copied to the cloud;
--         'none' = local only (caches, sessions, totals worked out by triggers)
create function platform.register_table(t regclass, sync text, append_only boolean default false)
returns void language plpgsql as $$
declare
  full_name text;
  schema_name text;
begin
  select n.nspname || '.' || c.relname, n.nspname into full_name, schema_name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = t;
  execute format('alter table %s add column if not exists created_at timestamptz not null default now()', t);
  execute format('alter table %s add column if not exists updated_at timestamptz not null default now()', t);
  execute format('alter table %s add column if not exists row_version bigint not null default 0', t);
  execute format('alter table %s add column if not exists row_node uuid', t);
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format(
    'create policy tenant on %s using (company_id = (select platform.company_id()) or (select platform.is_system()))
     with check (company_id = (select platform.company_id()) or (select platform.is_system()))', t);
  execute format('create trigger zz_stamp before insert or update on %s for each row execute function platform.stamp_row()', t);
  if sync <> 'none' then
    execute format('create trigger zz_log after insert or update or delete on %s for each row execute function platform.log_change()', t);
  end if;
  execute format('grant usage on schema %I to mubinflow_app', schema_name);
  if append_only then
    execute format('create trigger aa_append_only before update or delete on %s for each row execute function platform.refuse_change()', t);
    execute format('grant select, insert on %s to mubinflow_app', t);
  else
    execute format('grant select, insert, update, delete on %s to mubinflow_app', t);
  end if;
  insert into platform.table_registry values (full_name, sync, append_only);
end $$;

grant usage on schema platform to mubinflow_app;
grant select on platform.node, platform.table_registry to mubinflow_app;
grant update (kind, company_id) on platform.node to mubinflow_app;
grant select, insert, update, delete on platform.sync_peer, platform.change_log, platform.sync_conflict to mubinflow_app;
alter table platform.sync_peer enable row level security;
alter table platform.change_log enable row level security;
alter table platform.sync_conflict enable row level security;
create policy tenant on platform.sync_peer using (company_id = (select platform.company_id()) or (select platform.is_system()));
create policy tenant on platform.change_log using (company_id = (select platform.company_id()) or (select platform.is_system()));
create policy tenant on platform.sync_conflict using (company_id = (select platform.company_id()) or (select platform.is_system()));

-- Settings: one value per company, or per branch. Each module validates its own keys.
create table platform.setting (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  key text not null,
  value jsonb not null,
  unique nulls not distinct (company_id, branch_id, key)
);
select platform.register_table('platform.setting', 'both');

-- Numbers without gaps, such as invoice numbers. Taken inside the transaction that uses them.
create table platform.counter (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  name text not null,
  value bigint not null,
  unique nulls not distinct (company_id, branch_id, name)
);
select platform.register_table('platform.counter', 'both');

-- Events: written with the change that caused them, delivered afterwards, exactly one effect per handler.
create table platform.event (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  type text not null,
  payload jsonb not null,
  occurred_at timestamptz not null
);
select platform.register_table('platform.event', 'none');
create table platform.event_delivery (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  event_id uuid not null references platform.event (id) on delete cascade,
  handler text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'dead')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  unique (event_id, handler)
);
select platform.register_table('platform.event_delivery', 'none');
create index on platform.event_delivery (next_attempt_at) where status = 'pending';

-- Regular jobs run once per company and period, even with several servers.
create table platform.job_run (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  job text not null,
  period text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  error text,
  unique (company_id, job, period)
);
select platform.register_table('platform.job_run', 'none');

create table platform.idempotency (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  key text not null,
  route text not null,
  status integer not null,
  response jsonb,
  unique (company_id, key)
);
select platform.register_table('platform.idempotency', 'none');

create table platform.audit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  at timestamptz not null,
  actor_kind text not null,
  actor_id uuid,
  actor_name text,
  approved_by uuid,
  device_id uuid,
  action text not null,
  entity text,
  entity_id uuid,
  details jsonb not null default '{}'
);
select platform.register_table('platform.audit', 'up', true);
create index on platform.audit (company_id, at desc);
create index on platform.audit (company_id, entity, entity_id);

create table platform.file (
  id uuid primary key,
  company_id uuid not null,
  mime text not null,
  size integer not null,
  width integer,
  height integer,
  name text,
  -- Where a picture comes from. Delivery apps ban some origins.
  origin text not null default 'own_photo'
    check (origin in ('own_photo', 'enhanced_photo', 'licensed_photo', 'library_illustration', 'ai_image', 'document')),
  attribution text,
  -- Public files (menu pictures, logos) can be opened by anyone who has the link.
  is_public boolean not null default false
);
select platform.register_table('platform.file', 'both');

create table platform.notification (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  -- Sent to one person, or to everyone who holds a permission.
  user_id uuid,
  permission text,
  kind text not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  params jsonb not null default '{}',
  link text,
  -- Same key twice within the company is the same alert.
  dedupe_key text,
  unique (company_id, dedupe_key),
  check (user_id is not null or permission is not null)
);
select platform.register_table('platform.notification', 'up');
create index on platform.notification (company_id, created_at desc);
create table platform.notification_read (
  id uuid primary key,
  company_id uuid not null,
  notification_id uuid not null,
  user_id uuid not null,
  unique (notification_id, user_id)
);
select platform.register_table('platform.notification_read', 'none');

-- Sessions for people, devices, guests and operators. Only a hash of the token is stored.
create table platform.session (
  id uuid primary key,
  company_id uuid,
  kind text not null check (kind in ('user', 'guest', 'device', 'operator')),
  subject_id uuid not null,
  device_id uuid,
  token_hash text not null unique,
  data jsonb not null default '{}',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index on platform.session (subject_id);
grant select, insert, update, delete on platform.session to mubinflow_app;
alter table platform.session enable row level security;
create policy tenant on platform.session using (company_id = (select platform.company_id()) or (select platform.is_system()));
