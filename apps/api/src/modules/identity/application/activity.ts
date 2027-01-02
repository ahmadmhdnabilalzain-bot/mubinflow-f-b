import type { identityApi, Permission, QueryOf } from '@mubinflow/contracts'
import { can, reachesBranch } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'

export async function listAudit(ctx: Ctx, query: QueryOf<typeof identityApi.listAudit>) {
  let select = ctx.tx
    .selectFrom('platform.audit as a')
    .leftJoin('identity.appUser as u', 'u.id', 'a.approvedBy')
    .select([
      'a.id',
      'a.at',
      'a.branchId',
      'a.actorKind',
      'a.actorName',
      'a.action',
      'a.entity',
      'a.entityId',
      'a.details',
    ])
    .select('u.name as approvedByName')
    .orderBy('a.id', 'desc')
    .limit(query.limit + 1)
  if (query.cursor) select = select.where('a.id', '<', query.cursor)
  if (query.action) select = select.where('a.action', 'like', `${query.action}%`)
  if (query.entityId) select = select.where('a.entityId', '=', query.entityId)
  if (query.branchId) select = select.where('a.branchId', '=', query.branchId)
  const rows = await select.execute()
  const items = rows
    .slice(0, query.limit)
    .filter((r) => !r.branchId || reachesBranch(ctx.actor, r.branchId))
    .map((r) => ({ ...r, details: r.details as Record<string, unknown> }))
  return { items, nextCursor: rows.length > query.limit ? (rows[query.limit - 1]?.id ?? null) : null }
}

export async function listNotifications(ctx: Ctx, query: QueryOf<typeof identityApi.listNotifications>) {
  // Alerts tell what goes on in the office. They wait, like the rest of it, for two-step sign-in.
  if (ctx.actor.data.twoStepDue) return { items: [], nextCursor: null, unread: 0 }
  const userId = ctx.actor.id ?? ''
  let select = ctx.tx
    .selectFrom('platform.notification as n')
    .leftJoin('platform.notificationRead as r', (j) =>
      j.onRef('r.notificationId', '=', 'n.id').on('r.userId', '=', userId),
    )
    .select([
      'n.id',
      'n.branchId',
      'n.userId',
      'n.permission',
      'n.kind',
      'n.severity',
      'n.params',
      'n.link',
      'n.createdAt',
    ])
    .select((eb) => eb('r.id', 'is not', null).as('read'))
    .orderBy('n.id', 'desc')
    .limit(200)
  if (query.cursor) select = select.where('n.id', '<', query.cursor)
  // Kinds this person asked not to see in the app.
  const muted = new Set(
    (
      await ctx.tx
        .selectFrom('platform.noticePreference')
        .select('kind')
        .where('userId', '=', userId)
        .where('inApp', '=', false)
        .execute()
    ).map((p) => p.kind),
  )
  const mine = (await select.execute()).filter(
    (n) =>
      !muted.has(n.kind) &&
      (n.userId ? n.userId === userId : can(ctx.actor, n.permission as Permission, n.branchId)),
  )
  const items = mine.slice(0, query.limit).map((n) => ({
    id: n.id,
    branchId: n.branchId,
    kind: n.kind,
    severity: n.severity,
    params: n.params as Record<string, unknown>,
    link: n.link,
    createdAt: n.createdAt,
    read: Boolean(n.read),
  }))
  return {
    items,
    nextCursor: mine.length > query.limit ? (items.at(-1)?.id ?? null) : null,
    unread: mine.filter((n) => !n.read).length,
  }
}

export async function readNotifications(ctx: Ctx, ids: string[]) {
  const userId = ctx.actor.id
  if (userId) {
    await ctx.tx
      .insertInto('platform.notificationRead')
      .values(
        ids.map((notificationId) => ({ id: ctx.newId(), companyId: ctx.companyId, notificationId, userId })),
      )
      .onConflict((c) => c.columns(['notificationId', 'userId']).doNothing())
      .execute()
  }
  return { ok: true as const }
}
