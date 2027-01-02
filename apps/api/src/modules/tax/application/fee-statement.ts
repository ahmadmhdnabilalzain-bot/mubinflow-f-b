import type { FeeStatement } from '@mubinflow/contracts'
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
