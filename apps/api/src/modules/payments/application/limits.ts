import type { Permission } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden } from '../../../platform/errors.ts'
import { permissionsOfUser } from '../../../platform/session.ts'

/**
 * Money above a limit needs somebody who may let that much go: the person doing it, or the manager whose PIN they
 * bring. A manager who already approved the action counts only when they may approve the amount too.
 */
export async function allowAmount(
  ctx: Ctx,
  fils: number,
  limitFils: number,
  large: Permission,
): Promise<void> {
  if (limitFils === 0 || fils <= limitFils) return
  if (!ctx.approvedBy) return ctx.allow(large)
  const approver = await permissionsOfUser(ctx.tx, ctx.approvedBy)
  const may = approver.everywhere.has(large) || approver.byBranch.get(ctx.branch)?.has(large)
  if (!may && !ctx.can(large)) throw forbidden(large)
}
