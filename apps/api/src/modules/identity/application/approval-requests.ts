/**
 * The same approval as a manager's PIN at the till, asked of their own phone instead. The one who asked gets the
 * one-use token once it is approved; nobody else ever sees it.
 */
import type { ApprovalAsked, ApprovalStatus, Permission } from '@mubinflow/contracts'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newToken } from '../../../platform/crypto.ts'
import { conflict, forbidden, notFound } from '../../../platform/errors.ts'
import { APPROVAL_SECONDS } from './devices.ts'

const row = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()

const until = (ctx: Ctx) => new Date(ctx.now.getTime() + APPROVAL_SECONDS * 1_000).toISOString()

export async function askApproval(
  ctx: Ctx,
  input: { permission: string; branchId?: string | null | undefined },
): Promise<{ id: string }> {
  const id = ctx.newId()
  const branchId = input.branchId ?? ctx.actor.homeBranchId
  await ctx.tx
    .insertInto('identity.approvalRequest')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      permission: input.permission,
      requestedBy: ctx.actor.id as string,
      requestedName: ctx.actor.name,
      state: 'waiting',
      expiresAt: until(ctx),
    })
    .execute()
  await ctx.notify({
    kind: 'identity.approval_wanted',
    severity: 'warning',
    permission: input.permission as Permission,
    ...(branchId ? { branchId } : {}),
    params: { name: ctx.actor.name },
    link: '/approvals',
    dedupeKey: `identity.approval:${id}`,
  })
  await ctx.live('approvals', { id })
  return { id }
}

const mayAnswer = (ctx: Ctx, request: { permission: string; branchId: string | null; requestedBy: string }) =>
  request.requestedBy !== ctx.actor.id && can(ctx.actor, request.permission as Permission, request.branchId)

/** What is waiting for this person to say yes or no. */
export async function approvalRequests(ctx: Ctx): Promise<ApprovalAsked[]> {
  const rows = await ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('state', '=', 'waiting')
    .where('expiresAt', '>', ctx.now.toISOString())
    .orderBy('expiresAt')
    .execute()
  return rows
    .filter((r) => mayAnswer(ctx, r))
    .map((r) => ({
      id: r.id,
      permission: r.permission,
      requestedBy: r.requestedName,
      expiresAt: r.expiresAt,
    }))
}

export async function answerApproval(ctx: Ctx, id: string, yes: boolean): Promise<void> {
  const request = await row(ctx, id)
  if (!request) throw notFound('Approval')
  if (!mayAnswer(ctx, request)) throw forbidden(request.permission as Permission)
  if (request.state !== 'waiting' || request.expiresAt <= ctx.now.toISOString()) {
    throw conflict('approval_lapsed', 'This was answered already or is too old')
  }
  await ctx.tx
    .updateTable('identity.approvalRequest')
    .set({
      state: yes ? 'approved' : 'refused',
      approverId: ctx.actor.id,
      approverName: ctx.actor.name,
      // Time for the till to fetch it and act.
      expiresAt: until(ctx),
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit(yes ? 'identity.approved_by_phone' : 'identity.refused_by_phone', {
    entity: 'approval',
    entityId: id,
    details: { permission: request.permission, askedBy: request.requestedName },
  })
  await ctx.live('approvals', { id })
}

export async function approvalStatus(ctx: Ctx, id: string): Promise<ApprovalStatus> {
  const request = await row(ctx, id)
  if (!request || request.requestedBy !== ctx.actor.id) throw notFound('Approval')
  const old = request.expiresAt <= ctx.now.toISOString()
  const base = { approverName: request.approverName, approvalToken: null }
  if (request.state === 'refused') return { ...base, state: 'refused' }
  if (old || request.state === 'taken') return { ...base, state: 'lapsed' }
  if (request.state === 'waiting') return { ...base, state: 'waiting' }
  // Approved: the token is made now, handed over once and never stored as it is.
  const approvalToken = newToken()
  await ctx.tx
    .insertInto('identity.approval')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: request.branchId,
      permission: request.permission,
      approverId: request.approverId as string,
      requestedBy: ctx.actor.id as string,
      tokenHash: hashToken(approvalToken),
      expiresAt: until(ctx),
    })
    .execute()
  await ctx.tx.updateTable('identity.approvalRequest').set({ state: 'taken' }).where('id', '=', id).execute()
  return { state: 'approved', approverName: request.approverName, approvalToken }
}
