import type { Ctx } from '../../../platform/context.ts'

export interface ColdReading {
  at: string
  tempTenthC: number
  ok: boolean
  byName: string
  correctiveAction: string | null
}

export interface ColdUnitOut {
  equipmentId: string
  name: string
  kind: 'fridge' | 'freezer'
  tempTenthC: number
  limitTenthC: number | null
  /** The first of the bad readings in a row. */
  warmSince: string
  /** The unit may have been warm from any time after this. */
  lastGoodAt: string | null
  readings: ColdReading[]
}

/** The fridges and freezers of the branch whose latest reading is outside the limit. */
export async function coldUnitsOut(ctx: Ctx): Promise<ColdUnitOut[]> {
  const units = await ctx.tx
    .selectFrom('compliance.equipment')
    .select(['id', 'name', 'kind'])
    .where('branchId', '=', ctx.branch)
    .where('active', '=', true)
    .where('kind', 'in', ['fridge', 'freezer'])
    .orderBy('name')
    .execute()
  const out: ColdUnitOut[] = []
  for (const unit of units) {
    const logs = await ctx.tx
      .selectFrom('compliance.safetyLog')
      .select([
        'id',
        'correctsId',
        'tempTenthC',
        'result',
        'data',
        'userName',
        'correctiveAction',
        'recordedAt',
      ])
      .where('branchId', '=', ctx.branch)
      .where('equipmentId', '=', unit.id)
      .where('kind', 'in', ['fridge', 'freezer'])
      .orderBy('recordedAt', 'desc')
      .limit(100)
      .execute()
    // A corrected record no longer says anything: the one that replaced it does.
    const corrected = new Set(logs.map((l) => l.correctsId))
    const standing = logs.filter((l) => !corrected.has(l.id) && l.tempTenthC !== null)
    const latest = standing[0]
    if (!latest || latest.result === 'ok') continue
    const good = standing.findIndex((l) => l.result === 'ok')
    const bad = good === -1 ? standing : standing.slice(0, good)
    const limits = latest.data as { limits?: { maxTenthC?: number } }
    out.push({
      equipmentId: unit.id,
      name: unit.name,
      kind: unit.kind as 'fridge' | 'freezer',
      tempTenthC: latest.tempTenthC as number,
      limitTenthC: limits.limits?.maxTenthC ?? null,
      warmSince: new Date(bad.at(-1)?.recordedAt ?? latest.recordedAt).toISOString(),
      lastGoodAt: good === -1 ? null : new Date(standing[good]?.recordedAt as string).toISOString(),
      // Newest last, with the good one before it all began: what an inspector follows.
      readings: standing
        .slice(0, good === -1 ? standing.length : good + 1)
        .reverse()
        .map((l) => ({
          at: new Date(l.recordedAt).toISOString(),
          tempTenthC: l.tempTenthC as number,
          ok: l.result === 'ok',
          byName: l.userName,
          correctiveAction: l.correctiveAction,
        })),
    })
  }
  return out
}
