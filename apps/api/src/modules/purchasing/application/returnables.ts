import type {
  ContainerCount,
  ContainerReceipt,
  ContainerReturn,
  ContainerSettlement,
  ReturnableBoard,
  ReturnableInput,
} from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { type ContainerMove, depositOf, held } from '../domain/returnables.ts'
import { getSupplier } from './suppliers.ts'

/* Kegs, crates, gas bottles and deposit bottles: counted per branch, their deposit a claim on the supplier. */

const lockContainers = (ctx: Ctx, returnableId: string) =>
  ctx.lock(`purchasing.returnable:${ctx.branch}:${returnableId}`)

const seen = async (ctx: Ctx, moveId: string) =>
  Boolean(
    await ctx.tx
      .selectFrom('purchasing.returnableMove')
      .select('id')
      .where('id', '=', moveId)
      .executeTakeFirst(),
  )

async function movesOf(ctx: Ctx, returnableId?: string) {
  let query = ctx.tx
    .selectFrom('purchasing.returnableMove')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('type', '<>', 'settled')
    .orderBy('date')
    .orderBy('at')
    .orderBy('id')
  if (returnableId) query = query.where('returnableId', '=', returnableId)
  return (await query.execute()).map((m) => ({
    returnableId: m.returnableId as string,
    billId: m.billId,
    type: m.type as ContainerMove['type'],
    qty: m.qty,
    fils: Number(m.fils),
    date: m.date,
  }))
}

/** What suppliers owe this branch back: deposits of what went back, less what was settled. */
async function claimsBySupplier(ctx: Ctx): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .selectFrom('purchasing.returnableMove')
    .select(['supplierId', 'type', 'fils'])
    .where('branchId', '=', ctx.branch)
    .where('type', 'in', ['returned', 'settled'])
    .execute()
  const claims = new Map<string, number>()
  for (const row of rows) {
    const sign = row.type === 'returned' ? 1 : -1
    claims.set(row.supplierId, (claims.get(row.supplierId) ?? 0) + sign * Number(row.fils))
  }
  return claims
}

/** Bills of this branch with what is still to pay on them. */
async function billsOf(ctx: Ctx, supplierIds: readonly string[]) {
  if (supplierIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('purchasing.bill as b')
    .select((eb) => [
      'b.id',
      'b.supplierId',
      'b.number',
      'b.date',
      'b.totalFils',
      eb
        .selectFrom('purchasing.payment as p')
        .select((e) => e.fn.sum<string>('p.amountFils').as('x'))
        .whereRef('p.billId', '=', 'b.id')
        .as('paid'),
      eb
        .selectFrom('purchasing.credit as c')
        .select((e) => e.fn.sum<string>('c.totalFils').as('x'))
        .whereRef('c.billId', '=', 'b.id')
        .as('credited'),
    ])
    .where('b.branchId', '=', ctx.branch)
    .where('b.supplierId', 'in', [...supplierIds])
    .orderBy('b.date')
    .execute()
  return rows.map((b) => ({
    id: b.id,
    supplierId: b.supplierId,
    number: b.number,
    date: b.date,
    openFils: Math.max(0, Number(b.totalFils) - Number(b.paid ?? 0) - Number(b.credited ?? 0)),
  }))
}

/** What the bills of this branch asked as container deposits, by bill. */
async function depositsBilled(ctx: Ctx, billId?: string) {
  let query = ctx.tx
    .selectFrom('purchasing.billLine as l')
    .innerJoin('purchasing.bill as b', 'b.id', 'l.billId')
    .select(['b.id', 'b.supplierId', 'b.number', 'b.date', 'l.netFils', 'l.vatFils', 'l.claimVat'])
    .where('b.branchId', '=', ctx.branch)
    .where('l.account', '=', 'returnables')
    .orderBy('b.date')
  if (billId) query = query.where('b.id', '=', billId)
  const bills = new Map<string, { supplierId: string; number: string; date: string; fils: number }>()
  for (const line of await query.execute()) {
    const bill = bills.get(line.id) ?? {
      supplierId: line.supplierId,
      number: line.number,
      date: line.date,
      fils: 0,
    }
    // VAT that cannot be claimed back is part of what was paid.
    bill.fils += Number(line.netFils) + (line.claimVat ? 0 : Number(line.vatFils))
    bills.set(line.id, bill)
  }
  // What the supplier has since credited on those lines is no longer asked.
  if (bills.size > 0) {
    const credits = await ctx.tx
      .selectFrom('purchasing.creditLine as c')
      .innerJoin('purchasing.billLine as l', 'l.id', 'c.billLineId')
      .select(['l.billId', 'l.claimVat', 'c.netFils', 'c.vatFils'])
      .where('l.billId', 'in', [...bills.keys()])
      .where('l.account', '=', 'returnables')
      .execute()
    for (const credit of credits) {
      const bill = bills.get(credit.billId)
      if (bill) bill.fils -= Number(credit.netFils) + (credit.claimVat ? 0 : Number(credit.vatFils))
    }
  }
  return bills
}

/**
 * A credit note against a deposit line is right for containers that never came. For recorded ones the deposit comes
 * back when they are given back, so crediting it as well would book the same money twice.
 */
export async function assertDepositNotRecorded(ctx: Ctx, billId: string, creditFils: number): Promise<void> {
  const bill = (await depositsBilled(ctx, billId)).get(billId)
  if (!bill) return
  await ctx.lock(`purchasing.bills:${bill.supplierId}`)
  const recorded = (await movesOf(ctx))
    .filter((m) => m.type === 'received' && m.billId === billId)
    .reduce((sum, m) => sum + m.fils, 0)
  if (recorded + creditFils > bill.fils) {
    throw conflict('deposit_recorded', 'Containers are recorded for this deposit: give them back instead')
  }
}

const dueBefore = (ctx: Ctx, returnDays: number | null) =>
  returnDays === null ? null : addDays(localDate(ctx.now), -returnDays)

export async function returnableBoard(ctx: Ctx): Promise<ReturnableBoard> {
  const rows = await ctx.tx
    .selectFrom('purchasing.returnable as r')
    .innerJoin('purchasing.supplier as s', 's.id', 'r.supplierId')
    .selectAll('r')
    .select('s.name as supplierName')
    .orderBy('s.name')
    .orderBy('r.name')
    .execute()
  const moves = await movesOf(ctx)
  const kinds = rows
    .map((r) => {
      const stock = held(moves.filter((m) => m.returnableId === r.id))
      const limit = dueBefore(ctx, r.returnDays)
      return {
        id: r.id,
        supplierId: r.supplierId,
        supplierName: r.supplierName,
        name: r.name,
        nameAr: r.nameAr,
        kind: r.kind as ReturnableBoard['kinds'][number]['kind'],
        depositFils: Number(r.depositFils),
        returnDays: r.returnDays,
        status: r.status as 'active' | 'archived',
        heldQty: stock.qty,
        heldFils: stock.fils,
        oldestOn: stock.oldestOn,
        overdue: stock.oldestOn !== null && limit !== null && stock.oldestOn < limit,
      }
    })
    // One that is no longer used still shows while some are here.
    .filter((k) => k.status === 'active' || k.heldQty > 0)

  const claimed = [...(await claimsBySupplier(ctx))].filter(([, fils]) => fils > 0)
  const open = await billsOf(
    ctx,
    claimed.map(([id]) => id),
  )
  const claims = []
  for (const [supplierId, fils] of claimed) {
    claims.push({
      supplierId,
      supplierName: (await getSupplier(ctx, supplierId)).name,
      fils,
      bills: open.filter((b) => b.supplierId === supplierId && b.openFils > 0),
    })
  }

  const billsToRecord = [...(await depositsBilled(ctx))]
    .map(([billId, bill]) => ({
      billId,
      supplierId: bill.supplierId,
      number: bill.number,
      date: bill.date,
      depositFils: bill.fils,
      recordedFils: moves
        .filter((m) => m.type === 'received' && m.billId === billId)
        .reduce((s, m) => s + m.fils, 0),
    }))
    .filter((b) => b.recordedFils < b.depositFils)
  return { kinds, claims, billsToRecord }
}

export async function saveReturnable(
  ctx: Ctx,
  id: string,
  input: z.output<typeof ReturnableInput>,
): Promise<void> {
  await getSupplier(ctx, input.supplierId)
  const row = {
    name: input.name,
    nameAr: input.nameAr || null,
    kind: input.kind,
    depositFils: input.depositFils,
    returnDays: input.returnDays ?? null,
    status: input.status,
  }
  await ctx.tx
    .insertInto('purchasing.returnable')
    .values({ id, companyId: ctx.companyId, supplierId: input.supplierId, ...row })
    // The supplier is not changed: what was received stays theirs.
    .onConflict((c) => c.column('id').doUpdateSet(row))
    .execute()
  await ctx.audit('purchasing.returnable_saved', {
    entity: 'returnable',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('purchasing')
}

async function kindRow(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('purchasing.returnable')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Container')
  return row
}

async function addMove(
  ctx: Ctx,
  move: {
    id: string
    supplierId: string
    returnableId: string | null
    type: 'received' | 'returned' | 'missing' | 'settled'
    qty: number
    fils: number
    billId?: string | null | undefined
    how?: 'bill' | 'bank' | 'cash' | undefined
    note?: string | null | undefined
    name: string
  },
): Promise<void> {
  const { name, ...row } = move
  await ctx.tx
    .insertInto('purchasing.returnableMove')
    .values({
      ...row,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      billId: move.billId ?? null,
      how: move.how ?? null,
      note: move.note || null,
      date: localDate(ctx.now),
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit(`purchasing.containers_${move.type}`, {
    entity: 'returnable',
    entityId: move.returnableId ?? move.supplierId,
    details: { name, count: move.qty, amountFils: move.fils },
  })
  await ctx.live('purchasing')
}

export async function receiveContainers(ctx: Ctx, input: z.output<typeof ContainerReceipt>): Promise<void> {
  const kind = await kindRow(ctx, input.returnableId)
  await lockContainers(ctx, kind.id)
  // Two people recording against one bill cannot record more than it asked for.
  if (input.billId) await ctx.lock(`purchasing.bills:${kind.supplierId}`)
  if (await seen(ctx, input.moveId)) return
  let fils = 0
  if (input.billId) {
    const bill = (await depositsBilled(ctx, input.billId)).get(input.billId)
    if (!bill || bill.supplierId !== kind.supplierId) throw notFound('Bill')
    const recorded = (await movesOf(ctx))
      .filter((m) => m.type === 'received' && m.billId === input.billId)
      .reduce((s, m) => s + m.fils, 0)
    fils = Number(kind.depositFils) * input.qty
    if (recorded + fils > bill.fils) {
      throw conflict('more_than_billed', 'The bill does not ask a deposit for this many')
    }
  }
  await addMove(ctx, {
    id: input.moveId,
    supplierId: kind.supplierId,
    returnableId: kind.id,
    type: 'received',
    qty: input.qty,
    fils,
    billId: input.billId,
    name: kind.name,
  })
}

async function takeOut(
  ctx: Ctx,
  kind: Awaited<ReturnType<typeof kindRow>>,
  moveId: string,
  type: 'returned' | 'missing',
  qty: number,
  note: string | null | undefined,
): Promise<void> {
  const stock = held(await movesOf(ctx, kind.id))
  if (qty > stock.qty) throw conflict('more_than_held', 'There are not that many here')
  const fils = depositOf(stock, qty)
  await addMove(ctx, {
    id: moveId,
    supplierId: kind.supplierId,
    returnableId: kind.id,
    type,
    qty,
    fils,
    note,
    name: kind.name,
  })
  if (fils === 0) return
  await ctx.emit('purchasing.returnable_moved', {
    moveId,
    supplierId: kind.supplierId,
    type,
    fils,
    date: localDate(ctx.now),
  })
}

export async function returnContainers(ctx: Ctx, input: z.output<typeof ContainerReturn>): Promise<void> {
  const kind = await kindRow(ctx, input.returnableId)
  await lockContainers(ctx, kind.id)
  if (await seen(ctx, input.moveId)) return
  await takeOut(ctx, kind, input.moveId, 'returned', input.qty, input.note)
}

/** A count: what is not there is written off with its deposit. */
export async function countContainers(ctx: Ctx, input: z.output<typeof ContainerCount>): Promise<void> {
  const kind = await kindRow(ctx, input.returnableId)
  await lockContainers(ctx, kind.id)
  if (await seen(ctx, input.moveId)) return
  const stock = held(await movesOf(ctx, kind.id))
  if (input.counted > stock.qty) {
    throw conflict('count_more_than_held', 'Record what came before counting more than was received')
  }
  if (input.counted === stock.qty) return
  await takeOut(ctx, kind, input.moveId, 'missing', stock.qty - input.counted, input.note)
}

/** The supplier gives the money back: off one of their bills, or into the bank or the safe. */
export async function settleContainers(ctx: Ctx, input: z.output<typeof ContainerSettlement>): Promise<void> {
  const supplier = await getSupplier(ctx, input.supplierId)
  await ctx.lock(`purchasing.bills:${supplier.id}`)
  if (await seen(ctx, input.moveId)) return
  const claimed = (await claimsBySupplier(ctx)).get(supplier.id) ?? 0
  if (input.fils > claimed) throw conflict('more_than_claimed', 'This is more than the supplier owes back')
  const billId = input.how === 'bill' ? (input.billId ?? null) : null
  if (input.how === 'bill') {
    const bill = (await billsOf(ctx, [supplier.id])).find((b) => b.id === billId)
    if (!bill) throw notFound('Bill')
    if (input.fils > bill.openFils) {
      throw conflict('more_than_open', 'This is more than is still to pay on that bill')
    }
    // Less is left to pay on that bill, as after a payment.
    await ctx.tx
      .insertInto('purchasing.payment')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        billId: bill.id,
        paymentId: input.moveId,
        date: localDate(ctx.now),
        amountFils: input.fils,
      })
      .execute()
  }
  await addMove(ctx, {
    id: input.moveId,
    supplierId: supplier.id,
    returnableId: null,
    type: 'settled',
    qty: 0,
    fils: input.fils,
    billId,
    how: input.how,
    name: supplier.name,
  })
  await ctx.emit('purchasing.returnable_moved', {
    moveId: input.moveId,
    supplierId: supplier.id,
    type: 'settled',
    fils: input.fils,
    date: localDate(ctx.now),
    how: input.how,
    billId,
  })
}

/** Once for each lot that has stayed too long. */
export async function remindReturnables(ctx: Ctx): Promise<void> {
  for (const kind of (await returnableBoard(ctx)).kinds.filter((k) => k.overdue)) {
    await ctx.notify({
      kind: 'purchasing.returnables_due',
      severity: 'warning',
      permission: 'purchasing.receive',
      params: { name: kind.name, count: kind.heldQty, supplier: kind.supplierName },
      link: '/purchasing/returnables',
      dedupeKey: `purchasing.returnables_due:${ctx.branch}:${kind.id}:${kind.oldestOn}`,
    })
  }
}
