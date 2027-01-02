import type { PaymentRow, Payout, PayoutInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { listValue } from '../../guests/index.ts'

interface Filter {
  branchId?: string
  from?: string
  to?: string
  method?: string | undefined
  unsettled?: boolean | undefined
}

/** Payments and refunds as one list, newest first. */
export async function moneyRows(ctx: Ctx, filter: Filter): Promise<PaymentRow[]> {
  const where = sql`
    ${filter.branchId ? sql`and m.branch_id = ${filter.branchId}` : sql``}
    ${filter.from ? sql`and m.business_day >= ${filter.from}` : sql``}
    ${filter.to ? sql`and m.business_day <= ${filter.to}` : sql``}
    ${filter.method ? sql`and m.method = ${filter.method}` : sql``}
    ${filter.unsettled ? sql`and i.id is null and m.method in ('card', 'online')` : sql``}`
  const { rows } = await sql<PaymentRow & { referenceId: string }>`
    select m.id, m.kind, m.at as taken_at, m.business_day, m.purpose, m.reference_id, m.method, m.amount_fils, m.tip_fils,
      coalesce(r.number, case when m.method = 'aggregator' then m.detail end) as invoice_number, m.by, m.detail, (i.id is not null) as settled
    from (
      select id, branch_id, 'payment' as kind, taken_at as at, business_day, purpose, reference_id, method,
        amount_fils,
        tip_fils, check_id, taken_by_name as by, detail
      from payments.payment
      union all
      select f.id, f.branch_id, 'refund', f.at, f.business_day, f.purpose, f.reference_id, f.method,
        f.amount_fils + f.rounding_fils, f.tip_fils,
        p.check_id, f.staff_name, f.reason
      from payments.refund f join payments.payment p on p.id = f.payment_id
      union all
      select id, branch_id, kind, at, business_day, 'check', id, 'aggregator', amount_fils, 0, null::uuid, app_name,
        about
      from payments.app_money
    ) m
    left join lateral (
      select number from payments.receipt where check_id = m.check_id order by at desc limit 1
    ) r on true
    left join payments.settlement_item i on i.item_id = m.id
    where true ${where}
    order by m.at desc, m.id desc
  `.execute(ctx.tx)
  // A pass is booked with the gift cards. Only the card itself says which of the two was sold.
  const passes = rows.some((r) => r.purpose === 'gift_card')
    ? new Set((await listValue(ctx)).filter((a) => a.kind === 'pass').map((a) => a.id))
    : new Set<string>()
  return rows.map(({ referenceId, ...row }) =>
    row.purpose === 'gift_card' && passes.has(referenceId) ? { ...row, purpose: 'pass' } : row,
  )
}

export async function payouts(ctx: Ctx): Promise<Payout[]> {
  const { rows } = await sql<Payout>`
    select s.id, s.provider, s.method, s.date, s.gross_fils, s.fee_fils, s.fee_vat_fils, s.net_fils,
      (select count(*)::int from payments.settlement_item i where i.settlement_id = s.id) as payments,
      s.recorded_by
    from payments.settlement s
    order by s.date desc, s.id desc
  `.execute(ctx.tx)
  return rows
}

/** What reached the bank, against the payments it was for. The ledger books the fee from it. */
export async function recordPayout(ctx: Ctx, id: string, input: PayoutInput): Promise<void> {
  await ctx.lock('payments.settlements')
  const known = await ctx.tx
    .selectFrom('payments.settlement')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()
  if (known) return
  const wanted = [...new Set(input.paymentIds)]
  const rows = (await moneyRows(ctx, { method: input.method, unsettled: true })).filter((r) =>
    wanted.includes(r.id),
  )
  if (rows.length !== wanted.length) {
    throw conflict('already_paid_out', 'Some of these are already in another payout')
  }
  const grossFils = rows.reduce((s, r) => s + (r.kind === 'refund' ? -1 : 1) * (r.amountFils + r.tipFils), 0)
  if (grossFils - input.feeFils - input.feeVatFils !== input.netFils) {
    throw invalid('payout_mismatch', 'The payments less the fee are not what reached the bank', {
      grossFils,
    })
  }
  await ctx.tx
    .insertInto('payments.settlement')
    .values({
      id,
      companyId: ctx.companyId,
      method: input.method,
      provider: input.provider,
      date: input.date,
      grossFils,
      feeFils: input.feeFils,
      feeVatFils: input.feeVatFils,
      netFils: input.netFils,
      recordedBy: ctx.actor.name,
    })
    .execute()
  await ctx.tx
    .insertInto('payments.settlementItem')
    .values(
      wanted.map((itemId) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        settlementId: id,
        itemId,
      })),
    )
    .execute()
  await ctx.emit('payments.settled', {
    settlementId: id,
    provider: input.provider,
    method: input.method,
    date: input.date,
    grossFils,
    feeFils: input.feeFils,
    feeVatFils: input.feeVatFils,
    netFils: input.netFils,
    // The ledger looks for the money under the payment's id, which refunds of it share.
    paymentIds: rows.filter((r) => r.kind === 'payment').map((r) => r.id),
  })
  await ctx.audit('payments.payout_recorded', {
    entity: 'payout',
    entityId: id,
    details: { provider: input.provider, netFils: input.netFils, feeFils: input.feeFils },
  })
}
