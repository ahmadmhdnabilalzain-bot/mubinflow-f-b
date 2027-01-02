import type { Permission } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'

/** The branches a person may see figures of: the one asked for, or every one of theirs. */
export async function branchesFor(ctx: Ctx, permission: Permission, branchId?: string) {
  const branches = await listBranches(ctx)
  const allowed = branches.filter(
    (b) => (!branchId || b.id === branchId) && ctx.inBranch(b.id).can(permission),
  )
  if (allowed.length === 0) throw forbidden(permission)
  return allowed
}
