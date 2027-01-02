import type { ApprovalRequestRow, BodyOf, identityApi, Permission } from '@mubinflow/contracts'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newToken } from '../../../platform/crypto.ts'
import { conflict, forbidden, notFound } from '../../../platform/errors.ts'

/** How long a question waits for an answer, and then how long the answer can be used. */
const WAIT_MINUTES = 5
const USE_SECONDS = 120

export async function askApproval(ctx: Ctx, input: BodyOf<typeof identityApi.askApproval>) {
  const id = ctx.newId()
  const branchId = input.branchId ?? ctx.actor.homeBranchId ?? null
  const expiresAt = new Date(ctx.now.getTime() + WAIT_MINUTES * 60_000).toISOString()
  await ctx.tx
    .insertInto('identity.approvalRequest')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      permission: input.permission,
      what: input.what ?? null,
      requestedBy: ctx.actor.id as string,
      requestedName: ctx.actor.name,
      askedAt: ctx.now.toISOString(),
      expiresAt,
    })
    .execute()
  // Whoever could type their PIN for it is told, on their phone too.
  await ctx.notify({
    kind: 'identity.approval_asked',
    permission: input.permission as Permission,
    branchId,
    severity: 'warning',
    params: { name: ctx.actor.name },
    link: '/approvals',
    dedupeKey: `identity.approval_asked:${id}`,
  })
  await ctx.live('approvals', { branchId })
  return { id, expiresAt }
}

const mayDecide = (ctx: Ctx, row: { permission: string; branchId: string | null; requestedBy: string }) =>
  row.requestedBy !== ctx.actor.id && can(ctx.actor, row.permission as Permission, row.branchId)

/** The questions this person can answer. */
export async function waitingApprovals(ctx: Ctx): Promise<ApprovalRequestRow[]> {
  const rows = await ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('state', '=', 'waiting')
    .where('expiresAt', '>', ctx.now.toISOString())
    .orderBy('askedAt')
    .limit(100)
    .execute()
  return rows
    .filter((row) => mayDecide(ctx, row))
    .map((row) => ({
      id: row.id,
      permission: row.permission,
      what: row.what,
      requestedName: row.requestedName,
      askedAt: row.askedAt,
    }))
}

const locked = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()

export async function decideApproval(ctx: Ctx, id: string, approve: boolean) {
  const row = await locked(ctx, id)
  if (!row) throw notFound('Question')
  if (!mayDecide(ctx, row)) throw forbidden(row.permission as Permission)
  if (row.state !== 'waiting' || row.expiresAt <= ctx.now.toISOString()) {
    throw conflict('approval_gone', 'This was already answered, or asked too long ago')
  }
  await ctx.tx
    .updateTable('identity.approvalRequest')
    .set({
      state: approve ? 'approved' : 'refused',
      decidedBy: ctx.actor.id,
      decidedName: ctx.actor.name,
      expiresAt: new Date(ctx.now.getTime() + USE_SECONDS * 1_000).toISOString(),
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit(approve ? 'identity.approval_given' : 'identity.approval_refused', {
    details: { permission: row.permission, for: row.requestedName },
  })
  await ctx.live('approvals', { branchId: row.branchId })
  return { ok: true as const }
}

/** The one who asked looks for the answer. A yes is handed out once, as the token a PIN would have given. */
export async function collectApproval(ctx: Ctx, id: string) {
  const row = await locked(ctx, id)
  if (!row || row.requestedBy !== ctx.actor.id) throw notFound('Question')
  const none = { approvalToken: null, approverName: row.decidedName }
  if (row.state === 'refused') return { state: 'refused' as const, ...none }
  if (row.state === 'used' || row.expiresAt <= ctx.now.toISOString())
    return { state: 'gone' as const, ...none }
  if (row.state === 'waiting') return { state: 'waiting' as const, ...none }
  const approvalToken = newToken()
  await ctx.tx
    .insertInto('identity.approval')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: row.branchId,
      permission: row.permission,
      approverId: row.decidedBy as string,
      requestedBy: ctx.actor.id,
      tokenHash: hashToken(approvalToken),
      expiresAt: row.expiresAt,
    })
    .execute()
  await ctx.tx.updateTable('identity.approvalRequest').set({ state: 'used' }).where('id', '=', id).execute()
  return { state: 'approved' as const, approvalToken, approverName: row.decidedName }
}
