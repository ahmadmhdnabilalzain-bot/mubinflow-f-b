import type { Reach } from '@mubinflow/contracts'
import { addDays, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { linkedBranch, silentVenues, venueLink } from '../../sync/index.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'

/** How long after closing it is still worth saying that a day has not come in, as for the summary itself. */
const LATE_HOURS = 6

export async function reach(ctx: Ctx): Promise<Reach> {
  const here = await linkedBranch(ctx)
  if (here) {
    const { cloudUrl } = await venueLink(ctx.services, ctx)
    return { here: here.branchId, cloudUrl, missing: [] }
  }
  const branches = await branchesFor(ctx, 'insights.view')
  const missing = (await silentVenues(ctx)).flatMap((v) => {
    const branch = branches.find((b) => b.id === v.branchId)
    return branch
      ? [{ branchId: branch.id, name: branch.name, nameAr: branch.nameAr, since: v.lastSeenAt }]
      : []
  })
  return { here: null, cloudUrl: null, missing }
}

/**
 * A branch with its own server writes its day up there. While that server is cut off nothing arrives, so the cloud says
 * that the day is not in.
 */
export async function tellOfMissingDays(ctx: Ctx): Promise<void> {
  const hour = new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000).getUTCHours()
  for (const server of await silentVenues(ctx)) {
    const branch = await getBranch(ctx, server.branchId)
    if ((hour - branch.closingHour + 24) % 24 >= LATE_HOURS) continue
    const day = addDays(await tradingDay(ctx, branch.id), -1)
    await ctx.notify({
      kind: 'insights.summary_missing',
      permission: 'insights.view',
      branchId: branch.id,
      link: '/reports',
      dedupeKey: `insights.summary_missing:${branch.id}:${day}`,
      params: { day, branch: branch.name },
    })
  }
}
