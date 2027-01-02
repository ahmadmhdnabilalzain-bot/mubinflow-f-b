import type { CashCheck, CashCheckInput } from '@mubinflow/contracts'
import { CASH_PURCHASE_LIMIT } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { entityAt } from '../../identity/index.ts'
import { type CashPaid, cashInYear } from '../domain/vat-return.ts'

/** Cash paid for purchases, each under the legal entity that bought. */
export async function cashPayments(ctx: Ctx): Promise<CashPaid[]> {
  const { rows } = await sql<CashPaid>`
    select c.source_id, c.payment_id, c.date, c.amount_fils,
      coalesce((select p.legal_entity_id from tax.purchase p
                 where p.source_id = c.source_id and p.source_type in ('bill', 'expense') limit 1),
               ${ctx.companyId}::uuid) as entity_id
    from tax.cash_payment c`.execute(ctx.tx)
  return rows
}

/** Before money is handed over: would this cash payment lose the VAT of a purchase? */
export async function checkCashLimit(ctx: Ctx, input: z.output<typeof CashCheckInput>): Promise<CashCheck> {
  const paid = await cashPayments(ctx)
  const added = new Map<string, number>()
  let overSupply = false
  for (const supply of input.supplies) {
    let before = 0
    let entityId: string | null = null
    if (supply.billId) {
      before = paid.filter((p) => p.sourceId === supply.billId).reduce((s, p) => s + p.amountFils, 0)
      const bill = await ctx.tx
        .selectFrom('tax.purchase')
        .select('legalEntityId')
        .where('sourceType', '=', 'bill')
        .where('sourceId', '=', supply.billId)
        .executeTakeFirst()
      if (bill) entityId = bill.legalEntityId ?? ctx.companyId
    }
    entityId ??= (await entityAt(ctx, input.branchId ?? ctx.branchId, input.date)).id
    added.set(entityId, (added.get(entityId) ?? 0) + supply.amountFils)
    overSupply ||= before + supply.amountFils > CASH_PURCHASE_LIMIT.perSupplyFils
  }
  const applies = input.date >= CASH_PURCHASE_LIMIT.validFrom
  // The worst of the entities that pay.
  const yearFils = Math.max(
    0,
    ...[...added].map(([entity, fils]) => cashInYear(paid, entity, input.date) + fils),
  )
  return {
    applies,
    overSupply: applies && overSupply,
    overYear: applies && yearFils > CASH_PURCHASE_LIMIT.perYearFils,
    yearFils,
    perSupplyFils: CASH_PURCHASE_LIMIT.perSupplyFils,
    perYearFils: CASH_PURCHASE_LIMIT.perYearFils,
  }
}
