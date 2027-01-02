/**
 * What renewing each licence and permit costs, and which of them fall due soon. The cost is the venue's own figure: fees
 * differ by authority, emirate and size, so none is guessed. Staff papers are counted from the staff files, not here.
 */
import { localDate } from '@mubinflow/core'
import { z } from 'zod'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { listItems } from './items.ts'
import type { Text } from './shared.ts'

const COSTS = 'compliance.renewal_costs'
const Costs = z.record(z.string(), z.int().min(0))

export interface LicenceRenewal {
  itemId: string
  branchId: string
  title: Text
  holderName: string
  expiresOn: string
  costFils: number | null
}

export async function licenceRenewals(ctx: Ctx, until: string): Promise<LicenceRenewal[]> {
  const out: LicenceRenewal[] = []
  for (const branch of await listBranches(ctx)) {
    const costs = await ctx.inBranch(branch.id).setting(COSTS, Costs, {})
    for (const item of await listItems(ctx, [branch.id])) {
      if (item.kind !== 'paper' || item.holder === 'staff' || item.dismissedReason) continue
      if (!item.expiresOn || item.expiresOn > until) continue
      out.push({
        itemId: item.id,
        branchId: item.branchId,
        title: item.title,
        holderName: item.holderName,
        expiresOn: item.expiresOn,
        costFils: costs[item.id] ?? null,
      })
    }
  }
  return out.sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))
}

export async function saveRenewalCost(ctx: Ctx, itemId: string, costFils: number | null) {
  const item = await ctx.tx
    .selectFrom('compliance.item')
    .select(['branchId', 'ruleKey', 'title'])
    .where('id', '=', itemId)
    .executeTakeFirst()
  if (!item) throw notFound('Licence')
  if (!can(ctx.actor, 'compliance.manage', item.branchId)) throw forbidden('compliance.manage')
  const here = ctx.inBranch(item.branchId)
  await here.lock(`compliance.renewal_costs:${item.branchId}`)
  const { [itemId]: _before, ...rest } = await here.setting(COSTS, Costs, {})
  await here.saveSetting(COSTS, costFils === null ? rest : { ...rest, [itemId]: costFils }, item.branchId)
  await here.audit('compliance.renewal_cost', {
    entity: 'licence',
    entityId: itemId,
    details: { name: item.title ?? item.ruleKey ?? '', costFils, date: localDate(ctx.now) },
  })
  await here.live('compliance')
  return { ok: true as const }
}
