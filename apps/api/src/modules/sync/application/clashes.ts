/**
 * Records changed in two places at once, said so that an owner can choose: which thing, which field, both values, who
 * changed it where and when, which one is used now, and setting either one by a normal, logged change.
 *
 * Like the exchange itself, this reads and writes the shared tables of every module by their names.
 */
import type { ClashField, ClashValue, SyncChange, SyncConflict } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { editItems } from '../../catalog/index.ts'
import { isHidden, neededFor } from '../domain/shown.ts'

type Row = Record<string, unknown>
type Side = 'kept' | 'dropped'

/** Where the id in a column of this name points, and what that record is called. */
const POINTS_AT: Readonly<Record<string, readonly [table: string, name: string]>> = {
  item_id: ['catalog.item', 'name'],
  menu_item_id: ['catalog.item', 'name'],
  option_id: ['catalog.option', 'name'],
  group_id: ['catalog.option_group', 'name'],
  follow_group_id: ['catalog.option_group', 'name'],
  menu_id: ['catalog.menu', 'name'],
  section_id: ['catalog.section', 'name'],
  step_id: ['catalog.combo_step', 'name'],
  brand_id: ['identity.brand', 'name'],
  branch_id: ['identity.branch', 'name'],
  of_branch_id: ['identity.branch', 'name'],
  home_branch_id: ['identity.branch', 'name'],
  from_branch_id: ['identity.branch', 'name'],
  to_branch_id: ['identity.branch', 'name'],
  usual_branch_id: ['identity.branch', 'name'],
  sold_at_branch_id: ['identity.branch', 'name'],
  kitchen_branch_id: ['identity.branch', 'name'],
  franchise_branch_id: ['identity.branch', 'name'],
  entity_id: ['identity.legal_entity', 'name'],
  user_id: ['identity.app_user', 'name'],
  to_user_id: ['identity.app_user', 'name'],
  from_user_id: ['identity.app_user', 'name'],
  assignee_id: ['identity.app_user', 'name'],
  created_by: ['identity.app_user', 'name'],
  decided_by: ['identity.app_user', 'name'],
  uploaded_by: ['identity.app_user', 'name'],
  role_id: ['identity.role', 'name'],
  device_id: ['identity.device', 'name'],
  guest_id: ['guests.guest', 'name'],
  friend_id: ['guests.guest', 'name'],
  referrer_id: ['guests.guest', 'name'],
  merged_into: ['guests.guest', 'name'],
  plan_id: ['guests.meal_plan', 'name'],
  reward_id: ['guests.reward', 'name'],
  campaign_id: ['guests.campaign', 'name'],
  ingredient_id: ['stock.ingredient', 'name'],
  substitute_id: ['stock.ingredient', 'name'],
  supplier_id: ['purchasing.supplier', 'name'],
  preferred_id: ['purchasing.supplier', 'name'],
  backup_id: ['purchasing.supplier', 'name'],
  staff_id: ['people.staff', 'name'],
  area_id: ['floor.area', 'name'],
  board_id: ['devices.menu_board', 'name'],
  app_id: ['channels.app', 'name'],
  channel_id: ['reservations.channel', 'name'],
}
const LISTS_AT: Readonly<Record<string, readonly [table: string, name: string]>> = {
  item_ids: ['catalog.item', 'name'],
  menu_item_ids: ['catalog.item', 'name'],
  buy_item_ids: ['catalog.item', 'name'],
  get_item_ids: ['catalog.item', 'name'],
  excluded_item_ids: ['catalog.item', 'name'],
  exclude_item_ids: ['catalog.item', 'name'],
  favourite_item_ids: ['catalog.item', 'name'],
  pass_item_ids: ['catalog.item', 'name'],
  section_ids: ['catalog.section', 'name'],
  branch_ids: ['identity.branch', 'name'],
  not_in_branches: ['identity.branch', 'name'],
  area_ids: ['floor.area', 'name'],
  table_ids: ['floor.dining_table', 'name'],
  combines_with: ['floor.dining_table', 'name'],
  guest_ids: ['guests.guest', 'name'],
}
/** Quantities kept in thousandths of the base unit. */
const QUANTITIES = new Set([
  'qty',
  'requested_qty',
  'sent_qty',
  'received_qty',
  'bottle_qty',
  'unit_qty',
  'per_unit_qty',
])

async function namesIn(ctx: Ctx, table: string, column: string, ids: readonly string[]) {
  const wanted = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  if (wanted.length === 0) return new Map<string, string>()
  const { rows } = await sql<{ id: string; name: string | null }>`
    select id, ${sql.ref(column)}::text as name from ${sql.table(table)} where id in (${sql.join(wanted)})`.execute(
    ctx.tx,
  )
  return new Map(rows.map((r) => [r.id, r.name ?? '']))
}

/** Settings and other structures in a line a person can follow, without the ids in them. */
function spelled(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(spelled).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    return Object.entries(value)
      .flatMap(([k, v]) => {
        const said = spelled(v)
        return said ? [`${k.replace(/_|(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase()}: ${said}`] : []
      })
      .join(' · ')
  }
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(value)) ? '' : String(value)
}

async function ingredientUnit(ctx: Ctx, table: string, row: Row | null) {
  const id = table === 'stock.ingredient' ? row?.id : row?.ingredient_id
  if (typeof id !== 'string') return undefined
  const names = await namesIn(ctx, 'stock.ingredient', 'base_unit', [id])
  return names.get(id) as ClashValue['unit']
}

async function shown(ctx: Ctx, table: string, column: string, row: Row | null): Promise<ClashValue> {
  const value = row?.[column]
  if (value === null || value === undefined || value === '') return { kind: 'none', value: null }
  const at = POINTS_AT[column]
  if (at && typeof value === 'string') {
    // A section of the room and a section of the menu are different things.
    const table_ = column === 'section_id' && table.startsWith('floor.') ? 'floor.section' : at[0]
    const name = (await namesIn(ctx, table_, at[1], [value])).get(value)
    return name === undefined ? { kind: 'gone', value: null } : { kind: 'text', value: name }
  }
  const list = LISTS_AT[column]
  if (list && Array.isArray(value)) {
    const names = await namesIn(ctx, list[0], list[1], value.map(String))
    return value.length === 0
      ? { kind: 'none', value: null }
      : { kind: 'text', value: value.map((id) => names.get(String(id)) ?? '…').join(', ') }
  }
  if (column.endsWith('_id')) {
    return column.endsWith('file_id') ? { kind: 'file', value: null } : { kind: 'gone', value: null }
  }
  if (typeof value === 'boolean') return { kind: 'yes_no', value }
  if (Array.isArray(value)) {
    return value.length === 0
      ? { kind: 'none', value: null }
      : { kind: 'words', value: null, items: value.map(String) }
  }
  if (typeof value === 'object') return { kind: 'text', value: spelled(value) }
  if (column.endsWith('_fils')) return { kind: 'money', value: Number(value) }
  if (column.endsWith('_micro')) return { kind: 'unit_cost', value: Number(value) }
  if (column.endsWith('_bp')) return { kind: 'percent', value: Number(value) }
  if (QUANTITIES.has(column)) {
    const unit = await ingredientUnit(ctx, table, row)
    if (unit) return { kind: 'quantity', value: Number(value), unit }
  }
  if (typeof value === 'number') return { kind: 'number', value }
  const text = String(value)
  if (/^\d{4}-\d\d-\d\d$/.test(text)) return { kind: 'date', value: text }
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(text))
    return { kind: 'datetime', value: new Date(text).toISOString() }
  return WORDS.has(column) ? { kind: 'word', value: text } : { kind: 'text', value: text }
}

/** Columns that hold one of a few fixed words. The screens have each of them in both languages. */
const WORDS = new Set([
  'action',
  'ahead_refund',
  'area',
  'base_unit',
  'channel',
  'direction',
  'emirate',
  'registered_emirate',
  'gives',
  'grp',
  'kind',
  'language',
  'method',
  'metric',
  'noise',
  'price_unit',
  'mode',
  'occasion',
  'order_language',
  'orientation',
  'origin',
  'pays_with',
  'reason',
  'returned_why',
  'approval',
  'answer',
  'nutri_mark',
  'type_paid',
  'vehicle',
  'why',
  'layout',
  'pays',
  'run_mode',
  'seating',
  'shape',
  'shift',
  'sold_by',
  'source',
  'state',
  'status',
  'storage',
  'subject',
  'system',
  'target_kind',
  'topic',
  'type',
  'vat_category',
  'vat_seller',
])

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

const differing = (table: string, kept: Row | null, dropped: Row | null) => {
  const columns = Object.keys(dropped ?? {}).filter((c) => kept && !same(kept[c], dropped?.[c]))
  return {
    shown: columns.filter((c) => !isHidden(table, c)),
    hidden: columns.some((c) => /sealed|secret|_hash$|token$|_key$/.test(c)),
  }
}

/** What the record is called: its own name, or the names of what it joins. */
async function thingOf(ctx: Ctx, table: string, row: Row | null): Promise<string> {
  if (!row) return ''
  for (const column of ['name', 'title', 'number', 'label', 'code', 'key', 'job']) {
    const own = row[column]
    if (typeof own === 'string' && own && !isHidden(table, column)) return own
    if (typeof own === 'number') return String(own)
  }
  const joined: string[] = []
  for (const column of [
    'item_id',
    'menu_item_id',
    'option_id',
    'ingredient_id',
    'guest_id',
    'staff_id',
    'supplier_id',
    'user_id',
    'area_id',
    'menu_id',
    'group_id',
    'branch_id',
  ]) {
    const id = row[column]
    const at = POINTS_AT[column]
    if (typeof id !== 'string' || !at) continue
    const name = (await namesIn(ctx, at[0], at[1], [id])).get(id)
    if (name) joined.push(name)
  }
  return joined.join(', ')
}

/** Who last changed the record to this version, as far as the activity log tells. */
async function changedBy(ctx: Ctx, table: string, rowId: string, row: Row): Promise<string | null> {
  if (typeof row.updated_at !== 'string') return null
  const at = new Date(row.updated_at)
  const near = (ms: number) => new Date(at.getTime() + ms).toISOString()
  const schema = table.split('.')[0] as string
  const found = await ctx.tx
    .selectFrom('platform.audit')
    .select(['actorName', 'entityId'])
    .where('at', '>=', near(-3_000))
    .where('at', '<=', near(3_000))
    .where((eb) => eb.or([eb('entityId', '=', rowId), eb('action', 'like', `${schema}.%`)]))
    .orderBy(sql`(entity_id is not distinct from ${rowId}) desc`)
    .orderBy('at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return found?.actorName ?? null
}

async function currentRow(ctx: Ctx, table: string, rowId: string): Promise<Row | null> {
  const { rows } = await sql<{ row: Row }>`
    select to_jsonb(t) as row from ${sql.table(table)} as t where t.id = ${rowId}`.execute(ctx.tx)
  return rows[0]?.row ?? null
}

const known = async (ctx: Ctx, table: string) =>
  Boolean(
    await sql`select 1 from platform.table_registry where table_name = ${table}`
      .execute(ctx.tx)
      .then((r) => r.rows.length),
  )

const withoutSecrets = (table: string, row: Row | null) =>
  row &&
  Object.fromEntries(
    Object.entries(row).filter(([c]) => ['id', 'row_node', 'updated_at'].includes(c) || !isHidden(table, c)),
  )

interface Stored {
  id: string
  tableName: string
  rowId: string
  kept: Row | null
  dropped: Row | null
  reason: SyncConflict['reason']
  createdAt: string
}

async function told(ctx: Ctx, clash: Stored): Promise<SyncConflict> {
  const { tableName: table, rowId, kept, dropped } = clash
  const readable = await known(ctx, table)
  const both = clash.reason === 'both_changed'
  const different = differing(table, kept, dropped)
  const now = readable ? await currentRow(ctx, table, rowId) : null
  const fields: ClashField[] = []
  // A record that was not accepted has one version: what it would have been.
  const columns = both
    ? different.shown
    : Object.keys(dropped ?? {}).filter(
        (c) => !isHidden(table, c) && dropped?.[c] !== null && !c.endsWith('_id'),
      )
  for (const column of readable ? columns : []) {
    fields.push({
      column,
      kept: await shown(ctx, table, column, kept),
      dropped: await shown(ctx, table, column, dropped),
      now:
        now && same(now[column], kept?.[column])
          ? 'kept'
          : now && same(now[column], dropped?.[column])
            ? 'dropped'
            : null,
    })
  }
  const record = now ?? kept ?? dropped
  const sides: SyncConflict['sides'] = []
  for (const side of ['kept', 'dropped'] as const) {
    const row = side === 'kept' ? kept : dropped
    if (!row) continue
    const node = typeof row.row_node === 'string' ? row.row_node : null
    const venue = node
      ? await ctx.tx
          .selectFrom('platform.syncPeer')
          .select('name')
          .where('nodeId', '=', node)
          .executeTakeFirst()
      : undefined
    sides.push({
      side,
      venue: venue?.name ?? null,
      by: await changedBy(ctx, table, rowId, row),
      at: typeof row.updated_at === 'string' ? new Date(row.updated_at).toISOString() : null,
      usable:
        both && now !== null && different.shown.some((c) => neededFor(table, c) && !same(now[c], row[c])),
    })
  }
  return {
    id: clash.id,
    tableName: table,
    rowId,
    kept: withoutSecrets(table, kept),
    dropped: withoutSecrets(table, dropped),
    reason: clash.reason,
    createdAt: clash.createdAt,
    thing: await thingOf(ctx, table, readable ? record : null),
    thingAr: typeof record?.name_ar === 'string' && record.name_ar ? record.name_ar : null,
    fields,
    sides,
    hidden: different.hidden,
  }
}

export async function listConflicts(ctx: Ctx): Promise<SyncConflict[]> {
  const rows = await ctx.tx
    .selectFrom('platform.syncConflict')
    .select(['id', 'tableName', 'rowId', 'kept', 'dropped', 'reason', 'createdAt'])
    .where('resolvedAt', 'is', null)
    .orderBy('createdAt', 'desc')
    .limit(200)
    .execute()
  // Tried again with every exchange, so these solve themselves once one of the two is changed.
  const duplicates = await ctx.tx
    .selectFrom('platform.syncWaiting')
    .select(['rowId', 'tableName', 'change', 'createdAt'])
    .where('error', 'like', 'duplicate key%')
    .orderBy('createdAt', 'desc')
    .limit(200)
    .execute()
  const clashes: Stored[] = [
    ...(rows as Stored[]),
    ...duplicates.map((d) => ({
      id: d.rowId,
      tableName: d.tableName,
      rowId: d.rowId,
      kept: null,
      dropped: (d.change as unknown as SyncChange).data as Row,
      reason: 'duplicate' as const,
      createdAt: d.createdAt,
    })),
  ]
  const out: SyncConflict[] = []
  for (const clash of clashes) out.push(await told(ctx, clash))
  return out
}

/** Changes that the module has to make itself, so that its history and its events are right. */
const THROUGH_ITS_MODULE: Readonly<
  Record<string, (ctx: Ctx, id: string, value: unknown) => Promise<unknown>>
> = {
  'catalog.item.price_fils': (ctx, id, value) =>
    editItems(ctx, { itemIds: [id], changes: { priceFils: Number(value) }, onDate: null, atTime: null }),
}

/** Sets what differs to the chosen version: an ordinary change, logged, which travels like any other. */
export async function useConflict(ctx: Ctx, id: string, side: Side): Promise<{ ok: true }> {
  const clash = (await ctx.tx
    .selectFrom('platform.syncConflict')
    .select(['id', 'tableName', 'rowId', 'kept', 'dropped', 'reason', 'createdAt'])
    .where('id', '=', id)
    .where('resolvedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst()) as Stored | undefined
  if (clash?.reason !== 'both_changed' || !(await known(ctx, clash.tableName))) throw notFound('Conflict')
  const { tableName: table, rowId } = clash
  const chosen = clash[side]
  const now = await currentRow(ctx, table, rowId)
  if (!chosen || !now) throw invalid('clash_gone', 'This record has been removed since')
  const columns = differing(table, clash.kept, clash.dropped).shown.filter(
    (c) => neededFor(table, c) && !same(now[c], chosen[c]),
  )
  if (columns.length === 0) throw invalid('clash_not_by_hand', 'This is changed on its own page')
  for (const column of columns) ctx.require(neededFor(table, column) as Parameters<Ctx['require']>[0])
  const plain: string[] = []
  for (const column of columns) {
    const through = THROUGH_ITS_MODULE[`${table}.${column}`]
    if (through) await through(ctx, rowId, chosen[column])
    else plain.push(column)
  }
  if (plain.length > 0) {
    // The database reads each value as the type of its column.
    await sql`update ${sql.table(table)} as t
      set (${sql.join(plain.map((c) => sql.id(c)))}) = row(${sql.join(plain.map((c) => sql.ref(`v.${c}`)))})
      from jsonb_populate_record(null::${sql.table(table)}, ${JSON.stringify(chosen)}::jsonb) as v
      where t.id = ${rowId}`.execute(ctx.tx)
  }
  await ctx.tx
    .updateTable('platform.syncConflict')
    .set({ resolvedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('sync.version_used', {
    entity: 'sync_conflict',
    entityId: rowId,
    details: { name: await thingOf(ctx, table, now), table, fields: columns.join(', '), side },
  })
  await ctx.live('sync')
  await ctx.live(table.split('.')[0] as Parameters<Ctx['live']>[0])
  return { ok: true }
}
