import type { Drill, Drills } from '../../../platform/drills.ts'
import { venueServers } from '../../sync/index.ts'
import { latestRuns } from '../infrastructure/runs.ts'
import { readStatusLines } from '../infrastructure/status-files.ts'

export const restoreDrills: Drills = {
  async own(services) {
    const directory = services.config.statusDir
    if (!directory) return null
    const lines = (await readStatusLines(directory))
      .filter((line) => line.kind === 'drill')
      .sort((a, b) => a.at.localeCompare(b.at))
    return {
      lastGoodAt: lines.findLast((line) => line.ok)?.at ?? null,
      failing: lines.at(-1)?.ok === false,
    }
  },
  async venues(ctx) {
    const found: (Drill & { branchName: string })[] = []
    for (const venue of await venueServers(ctx)) {
      const { drill } = await latestRuns(ctx, venue.branchId)
      found.push({
        branchName: venue.name,
        lastGoodAt: drill?.lastOkAt ?? null,
        failing: drill?.last?.ok === false,
      })
    }
    return found
  },
}
