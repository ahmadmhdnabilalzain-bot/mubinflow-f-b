import type { EventPayload } from '@mubinflow/contracts'
import { addDays, allocate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { addMonths, monthOf } from '../domain/periods.ts'
import { accountIds } from './accounts.ts'
import { recognise } from './recurring.ts'
import { today } from './reports.ts'

/** The asset made from one line of a bill has the same id on every server, so it is made and found once. */
const assetId = (ctx: Ctx, billId: string, line: number, part = 0) =>
  sql<string>`platform.stable_id('ledger.asset', ${ctx.companyId}::text, ${billId}::text, ${`${line}/${part}`}::text)`

const addAsset = async (
  ctx: Ctx,
  asset: {
    id: ReturnType<typeof assetId>
    branchId: string | null
    name: string
    totalFils: number
    startsOn: string
    months: number
  },
) => {
  await ctx.tx
    .insertInto('ledger.recurring')
    .values({
      ...asset,
      companyId: ctx.companyId,
      accountId: (await accountIds(ctx)).depreciation,
      vatFils: 0,
      payMonthly: false,
      asset: true,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

/**
 * Equipment on a supplier bill. The bill already booked it as equipment and as owed to the supplier; here it starts
 * being written off, month by month, like equipment entered by hand.
 */
export async function assetsFromBill(ctx: Ctx, bill: EventPayload<'purchasing.bill_posted'>) {
  let added = false
  for (const [i, line] of bill.lines.entries()) {
    const costFils = line.costFils ?? line.netFils
    if (!line.writeOffMonths || costFils <= 0) continue
    await addAsset(ctx, {
      id: assetId(ctx, bill.billId, i),
      branchId: ctx.branchId,
      name: `${line.description} (${bill.supplierName} ${bill.number})`,
      totalFils: costFils,
      startsOn: bill.date,
      months: line.writeOffMonths,
    })
    added = true
  }
  // The months already begun are booked at once. A venue leaves that to the cloud, which does all of them each night.
  if (added && (await runsCompanyWork(ctx))) await recognise(ctx, await today(ctx))
}

/**
 * Part of the equipment was credited back. What is written off already stays; the rest of the schedule ends and a new
 * one carries what is left, less the credit, over the months that remain.
 */
export async function assetsAfterCredit(ctx: Ctx, credit: EventPayload<'purchasing.supplier_credit_posted'>) {
  const billId = credit.billId
  if (!billId) return
  for (const line of credit.lines ?? []) {
    if (line.account !== 'equipment' || line.billLine === undefined || line.costFils <= 0) continue
    const find = (part: number) =>
      ctx.tx
        .selectFrom('ledger.recurring')
        .selectAll()
        .where('id', '=', assetId(ctx, billId, line.billLine ?? 0, part))
        .executeTakeFirst()
    // The newest schedule of this bill line: an earlier credit may already have replaced the first.
    let row = await find(0)
    if (!row) continue
    let part = 0
    for (let next = await find(1); next; next = await find(part + 1)) {
      row = next
      part += 1
    }
    if (row.stoppedOn) continue
    const booked = await ctx.tx
      .selectFrom('ledger.entry')
      .select('id')
      .where('sourceType', '=', 'recurring')
      .where('sourceKey', 'like', `${row.id}:%`)
      .execute()
    const done = booked.length
    const equalShares = allocate(
      row.totalFils,
      Array.from({ length: row.months }, () => 1),
    )
    const left = row.totalFils - equalShares.slice(0, done).reduce((s, f) => s + f, 0) - line.costFils
    const change = ctx.tx.updateTable('ledger.recurring').where('id', '=', row.id)
    if (done === 0) {
      if (left > 0) await change.set({ totalFils: left }).execute()
      // Nothing is left and nothing was written off: the schedule ends before it begins.
      else await change.set({ stoppedOn: addDays(row.startsOn.slice(0, 8) + '01', -1) }).execute()
      continue
    }
    await change.set({ stoppedOn: `${addMonths(monthOf(row.startsOn), done - 1)}-01` }).execute()
    if (left <= 0 || done >= row.months) continue
    await addAsset(ctx, {
      id: assetId(ctx, billId, line.billLine, part + 1),
      branchId: row.branchId,
      name: row.name,
      totalFils: left,
      startsOn: `${addMonths(monthOf(row.startsOn), done)}-01`,
      months: row.months - done,
    })
  }
}
