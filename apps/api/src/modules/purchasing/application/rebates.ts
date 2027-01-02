import type { Rebate, RebateInput, RebateReceivedInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { rebateEarned } from '../domain/consignment.ts'
import { getSupplier } from './suppliers.ts'

/** Goods bought from a supplier in the agreement's days, in every branch, less what was credited back. */
async function purchases(ctx: Ctx, supplierId: string, from: string, to: string | null): Promise<number> {
  let bills = ctx.tx
    .selectFrom('purchasing.billLine as l')
    .innerJoin('purchasing.bill as b', 'b.id', 'l.billId')
    .select((eb) => eb.fn.sum<string>('l.netFils').as('fils'))
    .where('b.supplierId', '=', supplierId)
    .where('l.account', '=', 'stock')
    .where('b.date', '>=', from)
  let credits = ctx.tx
    .selectFrom('purchasing.credit as c')
    .innerJoin('purchasing.bill as b', 'b.id', 'c.billId')
    .select((eb) => eb.fn.sum<string>('c.netFils').as('fils'))
    .where('c.supplierId', '=', supplierId)
    .where('b.date', '>=', from)
  if (to) {
    bills = bills.where('b.date', '<=', to)
    credits = credits.where('b.date', '<=', to)
  }
  return (
    Number((await bills.executeTakeFirst())?.fils ?? 0) -
    Number((await credits.executeTakeFirst())?.fils ?? 0)
  )
}

export async function listRebates(ctx: Ctx): Promise<Rebate[]> {
  const rows = await ctx.tx
    .selectFrom('purchasing.rebate as r')
    .innerJoin('purchasing.supplier as s', 's.id', 'r.supplierId')
    .select([
      'r.id',
      'r.supplierId',
      's.name as supplierName',
      's.nameAr as supplierNameAr',
      'r.rateBp',
      'r.fromDate',
      'r.toDate',
      'r.minPurchasesFils',
      'r.note',
    ])
    .orderBy('r.fromDate', 'desc')
    .orderBy('s.name')
    .execute()
  const out: Rebate[] = []
  for (const r of rows) {
    const came = await ctx.tx
      .selectFrom('purchasing.rebateReceived')
      .select((eb) => eb.fn.sum<string>('netFils').as('fils'))
      .where('rebateId', '=', r.id)
      .executeTakeFirst()
    const bought = await purchases(ctx, r.supplierId, r.fromDate, r.toDate)
    const earnedFils = rebateEarned(bought, r.rateBp, r.minPurchasesFils)
    const receivedFils = Number(came?.fils ?? 0)
    out.push({ ...r, purchasesFils: bought, earnedFils, receivedFils, owedFils: earnedFils - receivedFils })
  }
  return out
}

export async function addRebate(ctx: Ctx, input: z.output<typeof RebateInput>) {
  await getSupplier(ctx, input.supplierId)
  if (input.toDate && input.toDate < input.fromDate) {
    throw invalid('rebate_days', 'The agreement ends before it starts')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.rebate')
    .values({
      id,
      companyId: ctx.companyId,
      supplierId: input.supplierId,
      rateBp: input.rateBp,
      fromDate: input.fromDate,
      toDate: input.toDate ?? null,
      minPurchasesFils: input.minPurchasesFils,
      note: input.note ?? null,
    })
    .execute()
  await ctx.audit('purchasing.rebate_agreed', { entity: 'supplier', entityId: input.supplierId })
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}

/** Stops an agreement after a day. What was earned until then stays owed. */
export async function endRebate(ctx: Ctx, id: string, toDate: string) {
  const row = await ctx.tx
    .selectFrom('purchasing.rebate')
    .select('fromDate')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Rebate')
  if (toDate < row.fromDate) throw invalid('rebate_days', 'The agreement ends before it starts')
  await ctx.tx.updateTable('purchasing.rebate').set({ toDate }).where('id', '=', id).execute()
  await ctx.audit('purchasing.rebate_ended', { entity: 'rebate', entityId: id, details: { toDate } })
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}

export async function receiveRebate(ctx: Ctx, id: string, input: z.output<typeof RebateReceivedInput>) {
  await ctx.lock(`purchasing.rebate:${id}`)
  const rebate = (await listRebates(ctx)).find((r) => r.id === id)
  if (!rebate) throw notFound('Rebate')
  if (input.netFils > rebate.owedFils) throw invalid('rebate_more', 'That is more than is still owed')
  const receivedId = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.rebateReceived')
    .values({
      id: receivedId,
      companyId: ctx.companyId,
      rebateId: id,
      date: input.date,
      netFils: input.netFils,
      vatFils: input.vatFils,
      how: input.how,
      reference: input.reference ?? null,
    })
    .execute()
  await ctx.emit('purchasing.rebate_received', {
    receivedId,
    rebateId: id,
    supplierId: rebate.supplierId,
    supplierName: rebate.supplierName,
    date: input.date,
    netFils: input.netFils,
    vatFils: input.vatFils,
    how: input.how,
  })
  await ctx.audit('purchasing.rebate_received', { entity: 'rebate', entityId: id })
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}
