import type { Ctx } from './context.ts'
import type { Services } from './services.ts'

/** When the last restore drill passed, and whether the newest one failed. */
export interface Drill {
  lastGoodAt: string | null
  failing: boolean
}

/** Filled by the module that keeps the reports, asked by the operator's console: neither imports the other. */
export interface Drills {
  /** This server's own. Null where somebody else looks after its backups. */
  own(services: Services): Promise<Drill | null>
  /** The venue servers of one company. */
  venues(ctx: Ctx): Promise<(Drill & { branchName: string })[]>
}

let source: Drills | null = null
export const provideDrills = (drills: Drills): void => {
  source = drills
}
export const drills = (): Drills | null => source
