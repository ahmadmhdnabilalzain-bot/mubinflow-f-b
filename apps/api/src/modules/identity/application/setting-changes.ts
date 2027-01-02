/**
 * "Take it back": the settings changed in the last day, with who changed them. Taking one back needs the right that
 * changing it did, and is refused where something may already stand on it.
 */
import type { Permission, SettingChange } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, forbidden, notFound } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { REVERSIBLE } from '../../../platform/setting-history.ts'

const DAY_MS = 24 * 3600_000

/** Whether this person could have made the change themselves. */
const may = (ctx: Ctx, change: { branchId: string | null; permission: string }) => {
  const permission = change.permission as Permission
  return change.branchId
    ? ctx.inBranch(change.branchId).can(permission)
    : ctx.actor.everywhere.has(permission)
}

const recent = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('platform.settingChange')
    .selectAll()
    .where('at', '>', new Date(ctx.now.getTime() - DAY_MS).toISOString())
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(200)
    .execute()

export async function settingChanges(ctx: Ctx): Promise<SettingChange[]> {
  const rows = (await recent(ctx)).filter((row) => may(ctx, row))
  const newest = new Set<string>()
  return rows.map((row) => {
    const of = `${row.branchId}:${row.key}`
    const standing = row.takenBackAt === null
    const latest = standing && !newest.has(of)
    if (standing) newest.add(of)
    return {
      id: row.id,
      key: row.key,
      branchId: row.branchId,
      byName: row.byName,
      at: row.at,
      takenBackBy: row.takenBackBy,
      takenBackAt: row.takenBackAt,
      canTakeBack: latest,
    }
  })
}

/** What has happened since that may rest on the value, if anything has. */
async function standsOnIt(ctx: Ctx, key: string, branchId: string | null, since: string): Promise<boolean> {
  const types = REVERSIBLE[key]?.blockedBy
  if (!types) return false
  // A venue's sales are announced on its own computer, which the cloud does not hear: it cannot tell, so it says no.
  if (!(await followsCloud(ctx.services))) {
    const venue = await ctx.tx
      .selectFrom('platform.syncPeer')
      .select('id')
      .where('kind', '=', 'venue')
      .where('revokedAt', 'is', null)
      .$if(branchId !== null, (q) => q.where('branchId', '=', branchId as string))
      .limit(1)
      .executeTakeFirst()
    if (venue) return true
  }
  const found = await ctx.tx
    .selectFrom('platform.event')
    .select('id')
    .where('type', 'in', types)
    .where('occurredAt', '>=', since)
    .$if(branchId !== null, (q) => q.where('branchId', '=', branchId as string))
    .limit(1)
    .executeTakeFirst()
  return found !== undefined
}

export async function takeBack(ctx: Ctx, id: string): Promise<void> {
  const change = await ctx.tx
    .selectFrom('platform.settingChange')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!change || Date.parse(change.at) <= ctx.now.getTime() - DAY_MS) throw notFound('Change')
  if (!may(ctx, change)) throw forbidden(change.permission)
  await ctx.lock(`setting:${change.branchId}:${change.key}`)
  const newer = await ctx.tx
    .selectFrom('platform.settingChange')
    .select('id')
    .where('key', '=', change.key)
    .where('branchId', change.branchId ? '=' : 'is', change.branchId)
    .where('takenBackAt', 'is', null)
    .where((eb) => eb.or([eb('at', '>', change.at), eb('at', '=', change.at).and('id', '>', change.id)]))
    .executeTakeFirst()
  const { rows } = await sql<{ same: boolean; taken: boolean }>`
    select s.value = c.after as same, c.taken_back_at is not null as taken
    from platform.setting_change c
    left join platform.setting s on s.key = c.key and s.branch_id is not distinct from c.branch_id
    where c.id = ${id}`.execute(ctx.tx)
  if (rows[0]?.taken) throw conflict('taken_back_already', 'This change was taken back already')
  // Something changed it since, here or on another server.
  if (newer || !rows[0]?.same)
    throw conflict('changed_since', 'It was changed again since. Take back the newer change first')
  if (await standsOnIt(ctx, change.key, change.branchId, change.at)) {
    throw conflict(
      'stands_on_it',
      'Sales, money or papers already rest on this. Change it on its own screen, from now on',
    )
  }
  let setting = ctx.tx.deleteFrom('platform.setting').where('key', '=', change.key)
  setting = setting.where('branchId', change.branchId ? '=' : 'is', change.branchId)
  if (change.before === null) await setting.execute()
  else {
    await ctx.tx
      .updateTable('platform.setting')
      .set({ value: json(change.before) })
      .where('key', '=', change.key)
      .where('branchId', change.branchId ? '=' : 'is', change.branchId)
      .execute()
  }
  await ctx.tx
    .updateTable('platform.settingChange')
    .set({ takenBackBy: ctx.actor.name, takenBackAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('identity.setting_taken_back', {
    entity: 'setting',
    entityId: id,
    details: { key: change.key },
  })
  await ctx.live('settings', { branchId: change.branchId })
}
