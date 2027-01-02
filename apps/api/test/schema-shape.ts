import pg from 'pg'

/**
 * Everything about a database that migrations decide, one line each, in a fixed order: two databases that answer the
 * same are alike, however they got there. The order of columns is left out, which an upgrade cannot keep.
 */
const SHAPE = `
with ours as (
  select oid, nspname from pg_namespace
  where nspname not in ('pg_catalog', 'information_schema') and nspname not like 'pg\\_%'
),
tables as (
  select c.oid, o.nspname || '.' || c.relname as name, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relacl
  from pg_class c join ours o on o.oid = c.relnamespace
  where c.relkind in ('r', 'v', 'm', 'S', 'p')
)
select line from (
  select 'relation ' || name || ' ' || relkind::text || ' rls=' || relrowsecurity || ' forced=' || relforcerowsecurity
    || ' grants=' || coalesce((select string_agg(g::text, ',' order by g::text) from unnest(relacl) g), '') as line
  from tables
  union all
  select 'column ' || t.name || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
    || ' notnull=' || a.attnotnull || ' default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
    || ' generated=' || a.attgenerated::text || ' identity=' || a.attidentity::text
    || ' grants=' || coalesce((select string_agg(g::text, ',' order by g::text) from unnest(a.attacl) g), '')
  from tables t
  join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = t.oid and d.adnum = a.attnum
  union all
  select 'constraint ' || t.name || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid)
  from pg_constraint c join tables t on t.oid = c.conrelid
  union all
  select 'index ' || pg_get_indexdef(i.indexrelid) from pg_index i join tables t on t.oid = i.indrelid
  union all
  select 'trigger ' || pg_get_triggerdef(g.oid) || ' enabled=' || g.tgenabled::text
  from pg_trigger g join tables t on t.oid = g.tgrelid where not g.tgisinternal
  union all
  select 'policy ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || cmd || ' ' || permissive || ' '
    || roles::text || ' using=' || coalesce(qual, '') || ' check=' || coalesce(with_check, '')
  from pg_policies
  union all
  select 'view ' || t.name || ' ' || pg_get_viewdef(t.oid) from tables t where t.relkind in ('v', 'm')
  union all
  select 'function ' || pg_get_functiondef(p.oid) || ' grants='
    || coalesce((select string_agg(g::text, ',' order by g::text) from unnest(p.proacl) g), '')
  from pg_proc p join ours o on o.oid = p.pronamespace
  where p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all
  select 'schema ' || nspname || ' grants='
    || coalesce((select string_agg(g::text, ',' order by g::text) from pg_namespace n, unnest(n.nspacl) g where n.oid = ours.oid), '')
  from ours
  union all
  select 'enum ' || o.nspname || '.' || t.typname || ' ' || string_agg(e.enumlabel, ',' order by e.enumsortorder)
  from pg_enum e join pg_type t on t.oid = e.enumtypid join ours o on o.oid = t.typnamespace
  group by o.nspname, t.typname
  union all
  select 'registered ' || r::text from platform.table_registry r
) all_lines
order by line`

export async function schemaShape(adminUrl: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: adminUrl })
  await client.connect()
  try {
    const { rows } = await client.query<{ line: string }>(SHAPE)
    return rows.map((r) => r.line)
  } finally {
    await client.end()
  }
}

/** What one has and the other has not. */
export function shapeDifference(
  upgraded: string[],
  fresh: string[],
): { onlyUpgraded: string[]; onlyNew: string[] } {
  const a = new Set(upgraded)
  const b = new Set(fresh)
  return { onlyUpgraded: upgraded.filter((l) => !b.has(l)), onlyNew: fresh.filter((l) => !a.has(l)) }
}
