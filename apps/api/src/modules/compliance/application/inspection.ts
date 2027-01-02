import type { Inspection } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { listChemicals, listEquipment, records } from './checks.ts'
import { listIncidents } from './incidents.ts'
import { listItems, readiness } from './items.ts'
import { oilCollections } from './oil.ts'
import { idChecks } from './serving.ts'
import { listBatches } from './trace.ts'
import { listVisits } from './visits.ts'

/** Everything an inspector asks for, read only, for one branch and period. */
export async function inspection(ctx: Ctx, period: { from: string; to: string }): Promise<Inspection> {
  if (period.to < period.from || addDays(period.from, 92) < period.to) {
    throw invalid('period_too_long', 'Choose at most three months')
  }
  const items = await listItems(ctx, [ctx.branch])
  await ctx.audit('compliance.inspection_opened', {
    entity: 'branch',
    entityId: ctx.branch,
    details: period,
  })
  return {
    ...period,
    generatedAt: ctx.now.toISOString(),
    readiness: await readiness(ctx, [ctx.branch], items),
    items,
    records: await records(ctx, period),
    equipment: await listEquipment(ctx),
    incidents: await listIncidents(ctx, period),
    visits: await listVisits(ctx),
    batches: await listBatches(ctx, period),
    chemicals: await listChemicals(ctx),
    idChecks: await idChecks(ctx, period),
    oilCollections: await oilCollections(ctx, period),
  }
}
