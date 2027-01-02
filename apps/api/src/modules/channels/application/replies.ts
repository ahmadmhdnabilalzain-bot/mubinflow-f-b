/**
 * What a delivery app has to be told. Wherever it happens it is written down; the cloud sends it, because only the
 * cloud has an address the apps know. A venue's rows reach the cloud by sync, within seconds while the line is up.
 */
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { runsCompanyWork, runsThisBranch } from '../../../platform/responsibility.ts'
import { type Reply, tells } from '../infrastructure/apps.ts'
import { connectionFor } from './connections.ts'
import { type Account, stableId, toAccount } from './shared.ts'

export async function queueReply(
  ctx: Ctx,
  app: Account,
  kind: Reply['kind'],
  /** Queued once for the same key. */
  key: string,
  content: Record<string, unknown>,
  ref: string | null = null,
): Promise<void> {
  if (!tells(ctx.services.config, app.mode)) return
  const added = await ctx.tx
    .insertInto('channels.reply')
    .values({
      id: await stableId(ctx, 'reply', app.id, kind, key),
      companyId: ctx.companyId,
      branchId: app.branchId,
      appId: app.id,
      kind,
      ref,
      content: json(content),
      queuedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (added) await ctx.inBranch(app.branchId).emit('channels.reply_queued', { appId: app.id })
}

/** Sends what is waiting for one app, oldest first, and stops at the first that fails so that the order is kept. */
export async function sendReplies(
  ctx: Ctx,
  appId: string,
  onGone?: (ctx: Ctx, app: Account, ref: string) => Promise<void>,
): Promise<void> {
  if (!(await runsCompanyWork(ctx))) return
  const row = await ctx.tx.selectFrom('channels.app').selectAll().where('id', '=', appId).executeTakeFirst()
  if (!row) return
  const app = toAccount(row)
  const connection = await connectionFor(ctx, app)
  if (!connection) return
  await ctx.lock(`channels.send:${appId}`)
  const unsent = await ctx.tx
    .selectFrom('channels.reply')
    .selectAll()
    .where('appId', '=', appId)
    .where('sentAt', 'is', null)
    .orderBy('queuedAt')
    .orderBy('id')
    .execute()
  // "Ready" never goes before "accept", even when the clock shows the same moment for both.
  const rank = (kind: string) => (kind === 'accept' ? 0 : kind === 'ready' ? 2 : 1)
  const waiting = unsent.sort(
    (a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt) || rank(a.kind) - rank(b.kind),
  )
  for (const reply of waiting) {
    // Sold-out lists and open or closed say everything as it is now: only the newest counts.
    const replaced =
      (reply.kind === 'availability' || reply.kind === 'store') &&
      waiting.some((w) => w.kind === reply.kind && w.queuedAt > reply.queuedAt)
    const result = replaced
      ? ({ ok: true } as const)
      : await connection.send({
          kind: reply.kind as Reply['kind'],
          ref: reply.ref,
          storeRef: app.storeRef,
          content: reply.content as Record<string, unknown>,
        })
    const done = result.ok || result.gone === true
    await ctx.tx
      .updateTable('channels.reply')
      .set({
        sentAt: done ? ctx.now.toISOString() : null,
        attempts: reply.attempts + 1,
        lastError: result.ok ? null : result.error,
      })
      .where('id', '=', reply.id)
      .execute()
    if (!result.ok && result.gone && reply.ref) await onGone?.(ctx.inBranch(app.branchId), app, reply.ref)
    if (!done) {
      if (reply.attempts === 2) {
        await ctx.notify({
          kind: 'channels.send_failed',
          severity: 'critical',
          branchId: app.branchId,
          permission: 'channels.work_orders',
          params: { app: app.name },
          link: '/delivery-apps',
          dedupeKey: `channels.send_failed:${reply.id}`,
        })
      }
      break
    }
  }
  await ctx.live('channels', { branchId: app.branchId })
}

/** Whether what happens to this branch is this server's to decide. */
export const decidesFor = (ctx: Ctx, branchId: string) => runsThisBranch(ctx.inBranch(branchId))
