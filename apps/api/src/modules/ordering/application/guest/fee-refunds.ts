import type { FeeRefund, FeeRefundInput } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { feeRefundDue } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../../platform/context.ts'
import { invalid } from '../../../../platform/errors.ts'

export async function feeRefunds(ctx: Ctx): Promise<FeeRefund[]> {
  const today = localDate(ctx.now)
  const rows = await ctx.tx
    .selectFrom('ordering.feeRefund')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('askedOn', 'desc')
    .orderBy('id', 'desc')
    .limit(500)
    .execute()
  return rows.map((r) => ({
    id: r.id,
    orderRef: r.orderRef,
    guestName: r.guestName,
    contact: r.contact,
    what: r.what,
    amountFils: r.amountFils,
    askedOn: r.askedOn,
    dueOn: r.dueOn,
    state: r.state as FeeRefund['state'],
    settledOn: r.settledOn,
    outcome: r.outcome,
    overdue: r.state === 'open' && r.dueOn < today,
  }))
}

/** The money itself goes back through payments; this is the record and its deadline. */
export async function saveFeeRefund(ctx: Ctx, id: string, input: z.output<typeof FeeRefundInput>) {
  const today = localDate(ctx.now)
  if (input.askedOn > today || (input.settledOn && input.settledOn > today)) {
    throw invalid('date_ahead', 'This date has not come yet')
  }
  const values = {
    ...input,
    dueOn: feeRefundDue(input.askedOn),
    settledOn: input.state === 'open' ? null : input.settledOn,
    outcome: input.state === 'open' ? null : input.outcome,
  }
  await ctx.tx
    .insertInto('ordering.feeRefund')
    .values({
      ...values,
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      loggedBy: ctx.actor.name,
      loggedAt: ctx.now.toISOString(),
    })
    .onConflict((c) =>
      c.column('id').doUpdateSet(values).where('ordering.feeRefund.branchId', '=', ctx.branch),
    )
    .execute()
  await ctx.audit('ordering.fee_refund_saved', {
    entity: 'feeRefund',
    entityId: id,
    details: { order: input.orderRef, state: input.state, amountFils: input.amountFils },
  })
  await ctx.live('ordering')
  return { ok: true as const }
}

/** Once a morning: fees due back within two days, or already late. */
export async function remindFeeRefunds(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const rows = await ctx.tx
    .selectFrom('ordering.feeRefund')
    .select(['id', 'orderRef', 'dueOn'])
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'open')
    .where('dueOn', '<=', addDays(today, 2))
    .execute()
  for (const row of rows) {
    const late = row.dueOn < today
    await ctx.notify({
      kind: late ? 'ordering.fee_refund_late' : 'ordering.fee_refund_due',
      severity: late ? 'critical' : 'warning',
      permission: 'ordering.setup',
      params: { order: row.orderRef, day: row.dueOn },
      link: '/guest-ordering',
      dedupeKey: `ordering.fee_refund:${row.id}:${late ? 'late' : 'due'}`,
    })
  }
}
