import { localDate } from '@mubinflow/core'
import { requirementsFor } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { profileOf, storedAnswers } from './setup.ts'
import { currentBranch } from './shared.ts'

const plateKey = (plate: string) => plate.replace(/[\s-]/g, '').toUpperCase()

/**
 * Whether a vehicle may not carry food from this branch: the branch moves food in its own vehicles, the research
 * found the permit for its emirate, and none is on file in date for the plate. Where the research is unsure the
 * line on the list asks, and nothing is stopped.
 */
export async function vehiclePermitCheck(ctx: Ctx): Promise<(plate: string | null) => boolean> {
  const branch = await currentBranch(ctx)
  const answers = (await storedAnswers(ctx, branch.id))?.answers ?? {}
  const day = localDate(ctx.now)
  const asked = requirementsFor(profileOf(branch, answers), day).some(
    (r) => r.holder === 'vehicle' && r.confidence !== 'unclear',
  )
  if (!asked) return () => false
  const rows = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select(['i.holderName', 'r.expiresOn'])
    .where('i.branchId', '=', branch.id)
    .where('i.holder', '=', 'vehicle')
    .where('i.ruleKey', 'like', 'vehicle_permit_%')
    .orderBy('r.recordedAt')
    .orderBy('r.id')
    .execute()
  const until = new Map(rows.map((r) => [plateKey(r.holderName), r.expiresOn]))
  return (plate) => {
    if (!plate) return false
    const end = until.get(plateKey(plate))
    return end === undefined || (end !== null && end < day)
  }
}
