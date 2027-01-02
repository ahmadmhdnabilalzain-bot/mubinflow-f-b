import type { Ctx } from '../../../platform/context.ts'
import { updateCheck } from '../domain/checks.ts'
import { latestRuns } from '../infrastructure/runs.ts'

/** Whether the last new version of a branch's server did not start, so the version before runs again. */
export async function updateTakenBack(ctx: Ctx, branchId: string): Promise<boolean> {
  const { update } = await latestRuns(ctx, branchId)
  return updateCheck(update).level === 'bad'
}
