import type { FeeStatement } from '@mubinflow/contracts'
import { applyRate } from '@mubinflow/core'
import { feeFor } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'

/** What one branch collected in a month for the municipality or tourism authority. */
export async function feeStatement(ctx: Ctx, month: string): Promise<FeeStatement> {
  const branch = await getBranch(ctx)
  const from = `${month}-01`
  const [y, m] = month.split('-').map(Number) as [number, number]
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  const { rows } = await sql<{
    day: string
    invoices: number
    salesFils: number
    serviceChargeFils: number
    feeFils: number
  }>`
    select business_day as day,
           sum(invoices)::int as invoices,
           sum(net_fils)::bigint as "sales_fils",
           sum(service_charge_fils)::bigint as "service_charge_fils",
           sum(municipality_fee_fils)::bigint as "fee_fils"
    from (
      select business_day, 1 as invoices, net_fils, service_charge_fils, municipality_fee_fils
        from tax.invoice
       where branch_id = ${branch.id} and (fee_profile ->> 'municipalityFeeBp')::int > 0
      union all
      select c.business_day, 0, -c.net_fils, -c.service_charge_fils, -c.municipality_fee_fils
        from tax.credit_note c join tax.invoice i on i.id = c.invoice_id
       where c.branch_id = ${branch.id} and (i.fee_profile ->> 'municipalityFeeBp')::int > 0
    ) s
    where business_day >= ${from}::date and business_day < ${`${next}-01`}::date
    group by business_day order by business_day`.execute(ctx.tx)
  const rule = feeFor(branch, from)
  const total = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + pick(r), 0)
  return {
    authority: rule?.authority ?? null,
    freeFood: await freeFood(ctx, branch, month),
    month,
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    emirate: branch.emirate,
    ruleKey: rule?.key ?? null,
    fileBy: rule?.fileByDay ? `${next}-${String(rule.fileByDay).padStart(2, '0')}` : null,
    days: rows,
    totals: {
      invoices: total((r) => r.invoices),
      salesFils: total((r) => r.salesFils),
      serviceChargeFils: total((r) => r.serviceChargeFils),
      feeFils: total((r) => r.feeFils),
    },
  }
}

/**
 * Sharjah hotels pay the fee on free food above a share of the year's sales (guidelines: 6% for four stars and above).
 * The share for other hotels is not stated, so the owner gives it; until then only the figures are shown.
 */
async function freeFood(
  ctx: Ctx,
  branch: { id: string; emirate: string; insideHotel: boolean },
  month: string,
): Promise<FeeStatement['freeFood']> {
  if (branch.emirate !== 'SHJ' || !branch.insideHotel) return null
  const year = `${month.slice(0, 4)}-01-01`
  const to = sql<string>`(${`${month}-01`}::date + interval '1 month' - interval '1 day')::date`
  const { rows } = await sql<{ valueFils: number; salesFils: number }>`
    select
      (select coalesce(sum(round(l.gross_fils * 10000.0 / (10000 + (i.fee_profile ->> 'vatBp')::int))), 0)
         from tax.invoice_line l join tax.invoice i on i.id = l.invoice_id
        where i.branch_id = ${branch.id} and i.business_day between ${year}::date and ${to}
          and l.amount_fils = 0 and l.discount_fils > 0)::bigint as value_fils,
      ((select coalesce(sum(net_fils), 0) from tax.invoice
         where branch_id = ${branch.id} and business_day between ${year}::date and ${to})
       - (select coalesce(sum(net_fils), 0) from tax.credit_note
           where branch_id = ${branch.id} and business_day between ${year}::date and ${to}))::bigint as sales_fils`.execute(
    ctx.tx,
  )
  const { valueFils, salesFils } = rows[0] as { valueFils: number; salesFils: number }
  const row = await ctx.tx
    .selectFrom('tax.feeProfile')
    .select(['freeFoodAllowanceBp', 'municipalityFeeBp'])
    .where('branchId', '=', branch.id)
    .where('validFrom', '<=', to)
    .orderBy('validFrom', 'desc')
    .limit(1)
    .executeTakeFirst()
  const allowanceBp = row?.freeFoodAllowanceBp ?? null
  const excessFils = allowanceBp === null ? null : Math.max(0, valueFils - applyRate(salesFils, allowanceBp))
  return {
    valueFils,
    salesFils,
    allowanceBp,
    excessFils,
    feeFils: excessFils === null ? null : applyRate(excessFils, row?.municipalityFeeBp ?? 0),
  }
}
