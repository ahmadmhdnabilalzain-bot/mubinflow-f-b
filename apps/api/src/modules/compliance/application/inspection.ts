import type { Inspection } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { calorieMethods, sellableMenu } from '../../catalog/index.ts'
import { getBranch } from '../../identity/index.ts'
import { listSuppliers } from '../../purchasing/index.ts'
import { latestInvoices } from '../../tax/index.ts'
import { alcoholReport } from './alcohol.ts'
import { listChemicals, listEquipment, records } from './checks.ts'
import { haccpPlan } from './haccp.ts'
import { listIncidents } from './incidents.ts'
import { listItems, readiness } from './items.ts'
import { oilCollections } from './oil.ts'
import { contractorVisits, illnesses } from './records-book.ts'
import { idChecks } from './serving.ts'
import { sortedWaste } from './sorting.ts'
import { listBatches } from './trace.ts'
import { listVisits } from './visits.ts'

/** Everything an inspector asks for, read only, for one branch and period. */
export async function inspection(ctx: Ctx, period: { from: string; to: string }): Promise<Inspection> {
  if (period.to < period.from || addDays(period.from, 92) < period.to) {
    throw invalid('period_too_long', 'Choose at most three months')
  }
  const items = await listItems(ctx, [ctx.branch])
  const branch = await getBranch(ctx)
  const methods = await calorieMethods(ctx)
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
    firms: await contractorVisits(ctx),
    illnesses: await illnesses(ctx),
    haccp: await haccpPlan(ctx),
    waste: await sortedWaste(ctx, period),
    suppliers: (await listSuppliers(ctx)).map(({ id, name, approval, licenceExpiresOn }) => ({
      id,
      name,
      approval,
      licenceExpiresOn,
    })),
    dishes: (await sellableMenu(ctx, { channel: 'waiter' })).items.map((i) => ({
      id: i.id,
      name: i.name,
      nameAr: i.nameAr,
      allergens: i.allergens,
      calories: i.calories,
      calorieMethod: methods.get(i.id) ?? null,
    })),
    invoices: ctx.can('tax.view') ? await latestInvoices(ctx) : [],
    alcohol:
      branch.alcoholLicensed && ctx.can('compliance.alcohol_report')
        ? await alcoholReport(ctx, period)
        : null,
  }
}
