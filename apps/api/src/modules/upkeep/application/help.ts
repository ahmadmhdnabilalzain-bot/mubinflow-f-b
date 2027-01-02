import type { HelpKind, HelpRequest, HelpTarget } from '@mubinflow/contracts'
import { isSupport } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict, notFound } from '../../../platform/errors.ts'
import { helpActions } from '../../../platform/help-actions.ts'
import { noteInSellerLog } from '../../operator/index.ts'

/**
 * Support only looks, with two exceptions it has to be let into each time: having a screen load itself again and
 * printing a test page. It asks, somebody at the venue says yes on their own screen, and both sides write it down.
 */
/** A request nobody answers is forgotten soon: a yes must be about what is happening now. */
const ASKED_FOR_MS = 5 * 60_000

export async function helpTargets(ctx: Ctx): Promise<{ asSupport: boolean; targets: HelpTarget[] }> {
  const targets: HelpTarget[] = []
  for (const [kind, action] of helpActions()) {
    for (const target of await action.targets(ctx)) targets.push({ kind, ...target })
  }
  return { asSupport: isSupport(ctx.actor), targets }
}

export async function askHelp(ctx: Ctx, input: { kind: HelpKind; targetId: string }) {
  if (!isSupport(ctx.actor)) {
    throw new AppError(403, 'support_only', 'Only support asks for this. Press the button yourself')
  }
  const target = (await helpActions().get(input.kind)?.targets(ctx))?.find((t) => t.id === input.targetId)
  if (!target) throw notFound('Screen or printer')
  await ctx.tx
    .insertInto('upkeep.helpRequest')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: input.kind,
      targetId: target.id,
      targetName: target.name,
      staffId: ctx.actor.id as string,
      askedBy: ctx.actor.name,
      askedAt: ctx.now.toISOString(),
      expiresAt: new Date(ctx.now.getTime() + ASKED_FOR_MS).toISOString(),
    })
    .execute()
  const details = { what: input.kind, name: target.name }
  await ctx.audit('upkeep.help_asked', { details })
  await noteInSellerLog(ctx, { staffId: ctx.actor.id, staffName: ctx.actor.name }, 'help_asked', details)
  await ctx.live('help')
  return { ok: true as const }
}

const open = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('upkeep.helpRequest')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('allowed', 'is', null)
    .where('expiresAt', '>', ctx.now.toISOString())

export async function pendingHelp(ctx: Ctx): Promise<HelpRequest[]> {
  // Support is not shown its own question with buttons it may not press.
  if (isSupport(ctx.actor)) return []
  const rows = await open(ctx).orderBy('askedAt').execute()
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    targetName: r.targetName,
    askedBy: r.askedBy,
    askedAt: r.askedAt,
  }))
}

export async function answerHelp(ctx: Ctx, id: string, allow: boolean) {
  const row = await open(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw conflict('help_gone', 'This request is over')
  await ctx.tx
    .updateTable('upkeep.helpRequest')
    .set({ allowed: allow, answeredBy: ctx.actor.name, answeredAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  if (allow) await helpActions().get(row.kind)?.run(ctx, row.targetId)
  const details = { what: row.kind, name: row.targetName, askedBy: row.askedBy }
  await ctx.audit(allow ? 'upkeep.help_allowed' : 'upkeep.help_refused', { details })
  await noteInSellerLog(
    ctx,
    { staffId: row.staffId, staffName: row.askedBy },
    allow ? 'help_allowed' : 'help_refused',
    { ...details, answeredBy: ctx.actor.name },
  )
  await ctx.live('help')
  return { ok: true as const }
}
