import type { BranchCauses } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { compareBranches, NEEDED_DAYS } from '../domain/branches.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { within } from './totals.ts'

const DAYS = 28

export async function branchCauses(ctx: Ctx): Promise<BranchCauses> {
  const allowed = await branchesFor(ctx, 'insights.view')
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const branchIds = allowed.map((b) => b.id)
  const scope = { from: addDays(today, -DAYS), to: addDays(today, -1), branchIds }
  const sales = await sql<{ branchId: string; days: string; bills: string; net: string; discount: string }>`
    select s.branch_id as "branchId",
      count(distinct s.business_day) filter (where s.order_id is not null) as days,
      count(*) filter (where s.doc = 'invoice' and s.replaces_invoice_id is null) as bills,
      sum(s.net_fils) as net, sum(s.discount_fils) as discount
    from insights.sale s where ${within(scope, 's')} group by 1`.execute(ctx.tx)
  const costs = await sql<{ branchId: string; cost: string }>`
    select c.branch_id as "branchId", sum(c.cost_fils) as cost from insights.cost c
    where ${within(scope, 'c')} group by 1`.execute(ctx.tx)
  const voids = await sql<{ branchId: string; value: string }>`
    select v.branch_id as "branchId", sum(v.value_fils) as value from insights.void v
    where ${within(scope, 'v')} group by 1`.execute(ctx.tx)
  const seeCost = branchIds.every((id) => ctx.inBranch(id).can('stock.view_cost'))
  const compared = compareBranches(
    allowed.map((branch) => {
      const s = sales.rows.find((r) => r.branchId === branch.id)
      const cost = costs.rows.find((r) => r.branchId === branch.id)
      return {
        branchId: branch.id,
        tradingDays: Number(s?.days ?? 0),
        bills: Number(s?.bills ?? 0),
        netFils: Number(s?.net ?? 0),
        // A branch with no cost at all has no recipes, not free food.
        costFils: seeCost && cost ? Number(cost.cost) : null,
        discountFils: Number(s?.discount ?? 0),
        voidFils: Number(voids.rows.find((r) => r.branchId === branch.id)?.value ?? 0),
      }
    }),
  )
  const names = new Map(allowed.map((b) => [b.id, b]))
  return {
    days: DAYS,
    needed: NEEDED_DAYS,
    leaderId: compared.leaderId,
    branches: compared.branches
      .map((b) => ({
        branchId: b.branchId,
        name: names.get(b.branchId)?.name ?? '',
        nameAr: names.get(b.branchId)?.nameAr ?? null,
        tradingDays: b.tradingDays,
        salesPerDayFils: b.salesPerDayFils,
        billsPerDay: b.billsPerDay,
        averageBillFils: b.averageBillFils,
        foodCostBp: b.foodCostBp,
        gapFils: b.gapFils,
        causes: b.causes,
      }))
      .sort((a, b) => b.salesPerDayFils - a.salesPerDayFils),
  }
}
