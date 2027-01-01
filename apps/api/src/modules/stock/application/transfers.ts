import type { Transfer } from '@mubinflow/contracts'
import { costOf, microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { loadBook } from './book.ts'
import { ingredientIndex } from './ingredients.ts'
import { post, today } from './movements.ts'

type Lines = { ingredientId: string; qty: number }[]

export async function listTransfers(ctx: Ctx): Promise<Transfer[]> {
  const rows = await ctx.tx
    .selectFrom('stock.transfer')
    .selectAll()
    .where((eb) => eb.or([eb('fromBranchId', '=', ctx.branch), eb('toBranchId', '=', ctx.branch)]))
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute()
  if (rows.length === 0) return []
  const lines = await ctx.tx
    .selectFrom('stock.transferLine as l')
    .innerJoin('stock.ingredient as i', 'i.id', 'l.ingredientId')
    .select([
      'l.transferId',
      'l.ingredientId',
      'i.name',
      'i.nameAr',
      'i.baseUnit',
      'l.requestedQty',
      'l.sentQty',
      'l.receivedQty',
    ])
    .where(
      'l.transferId',
      'in',
      rows.map((r) => r.id),
    )
    .orderBy('i.name')
    .execute()
  const linesOf = Map.groupBy(lines, (l) => l.transferId)
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    fromBranchId: r.fromBranchId,
    toBranchId: r.toBranchId,
    status: r.status as Transfer['status'],
    createdAt: r.createdAt,
    note: r.note,
    lines: (linesOf.get(r.id) ?? []).map(({ transferId: _, ...l }) => ({
      ...l,
      baseUnit: l.baseUnit as Transfer['lines'][number]['baseUnit'],
    })),
  }))
}

/** Takes goods out of this branch, at today's cost, and records what left. */
async function dispatch(ctx: Ctx, transferId: string, toBranchId: string, lines: Lines) {
  const book = await loadBook(ctx)
  const day = await today(ctx)
  let micro = 0
  for (const line of lines) {
    const unit = book.unit(line.ingredientId).cost
    await ctx.tx
      .insertInto('stock.transferLine')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        transferId,
        ingredientId: line.ingredientId,
        sentQty: line.qty,
        unitCostMicro: unit,
      })
      .onConflict((c) =>
        c.columns(['transferId', 'ingredientId']).doUpdateSet({ sentQty: line.qty, unitCostMicro: unit }),
      )
      .execute()
    micro += costOf(line.qty, unit)
  }
  await post(
    ctx,
    lines.map((l) => ({
      ingredientId: l.ingredientId,
      qty: -l.qty,
      kind: 'transfer_out' as const,
      sourceId: transferId,
      unitCost: book.unit(l.ingredientId).cost,
    })),
    day,
  )
  const valueFils = microToFils(micro)
  if (valueFils !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: transferId,
      kind: 'transfer_out',
      valueFils: -valueFils,
      businessDay: day,
    })
  }
  await ctx.notify({
    kind: 'stock.transfer_sent',
    branchId: toBranchId,
    params: { branch: (await getBranch(ctx)).name },
    link: '/stock/transfers',
    permission: 'stock.transfer',
    dedupeKey: `stock.transfer_sent:${transferId}`,
  })
}

async function checkLines(ctx: Ctx, lines: Lines): Promise<void> {
  const known = await ingredientIndex(
    ctx,
    lines.map((l) => l.ingredientId),
  )
  if (known.length !== new Set(lines.map((l) => l.ingredientId)).size || known.length !== lines.length) {
    throw invalid('transfer_lines', 'Each ingredient can be listed once')
  }
}

export async function createTransfer(
  ctx: Ctx,
  input: {
    direction: 'send' | 'request'
    otherBranchId: string
    note?: string | null | undefined
    lines: Lines
  },
) {
  if (input.otherBranchId === ctx.branch) throw invalid('same_branch', 'Choose another branch')
  await getBranch(ctx, input.otherBranchId)
  const lines = input.lines.filter((l) => l.qty > 0)
  if (lines.length === 0) throw invalid('transfer_lines', 'Enter a quantity')
  await checkLines(ctx, lines)
  const sending = input.direction === 'send'
  const id = ctx.newId()
  await ctx.tx
    .insertInto('stock.transfer')
    .values({
      id,
      companyId: ctx.companyId,
      number: await ctx.nextNumber('stock.transfer'),
      fromBranchId: sending ? ctx.branch : input.otherBranchId,
      toBranchId: sending ? input.otherBranchId : ctx.branch,
      status: sending ? 'sent' : 'requested',
      note: input.note ?? null,
    })
    .execute()
  if (sending) await dispatch(ctx, id, input.otherBranchId, lines)
  else {
    await ctx.tx
      .insertInto('stock.transferLine')
      .values(
        lines.map((l) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          transferId: id,
          ingredientId: l.ingredientId,
          requestedQty: l.qty,
        })),
      )
      .execute()
    await ctx.notify({
      kind: 'stock.transfer_requested',
      branchId: input.otherBranchId,
      params: { branch: (await getBranch(ctx)).name },
      link: '/stock/transfers',
      permission: 'stock.transfer',
      dedupeKey: `stock.transfer_requested:${id}`,
    })
  }
  await ctx.audit('stock.transfer_created', {
    entity: 'transfer',
    entityId: id,
    details: { direction: input.direction },
  })
  await ctx.live('stock', { branchId: null })
  return { id }
}

export async function moveTransfer(
  ctx: Ctx,
  id: string,
  action: 'send' | 'receive' | 'cancel',
  given: Lines,
) {
  const transfer = await ctx.tx
    .selectFrom('stock.transfer')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!transfer || (transfer.fromBranchId !== ctx.branch && transfer.toBranchId !== ctx.branch))
    throw notFound('Transfer')
  const lines = await ctx.tx
    .selectFrom('stock.transferLine')
    .selectAll()
    .where('transferId', '=', id)
    .execute()
  const set = (status: Transfer['status']) =>
    ctx.tx.updateTable('stock.transfer').set({ status }).where('id', '=', id).execute()

  if (action === 'send') {
    if (transfer.status !== 'requested' || transfer.fromBranchId !== ctx.branch) {
      throw conflict('transfer_state', 'This transfer cannot be sent from here')
    }
    const sending = given.filter((l) => l.qty > 0)
    if (sending.length === 0) throw invalid('transfer_lines', 'Enter a quantity')
    await checkLines(ctx, sending)
    await dispatch(ctx, id, transfer.toBranchId, sending)
    await set('sent')
  } else if (action === 'receive') {
    if (transfer.status !== 'sent' || transfer.toBranchId !== ctx.branch) {
      throw conflict('transfer_state', 'This transfer cannot be received here')
    }
    const day = await today(ctx)
    const sent = lines.filter((l) => (l.sentQty ?? 0) > 0)
    const arrived = sent.map((line) => ({
      line,
      qty: given.find((g) => g.ingredientId === line.ingredientId)?.qty ?? line.sentQty ?? 0,
    }))
    for (const { line, qty } of arrived) {
      await ctx.tx
        .updateTable('stock.transferLine')
        .set({ receivedQty: qty })
        .where('id', '=', line.id)
        .execute()
    }
    await post(
      ctx,
      arrived.map(({ line, qty }) => ({
        ingredientId: line.ingredientId,
        qty,
        kind: 'transfer_in' as const,
        sourceId: id,
        unitCost: line.unitCostMicro ?? 0,
      })),
      day,
    )
    const valueFils = microToFils(arrived.reduce((s, a) => s + costOf(a.qty, a.line.unitCostMicro ?? 0), 0))
    if (valueFils !== 0) {
      await ctx.emit('stock.value_changed', {
        sourceId: id,
        kind: 'transfer_in',
        valueFils,
        businessDay: day,
      })
    }
    await set('received')
  } else {
    // A request can be dropped by either side. Goods already sent can only be called back by the sender.
    if (transfer.status === 'sent' && transfer.fromBranchId === ctx.branch) {
      const day = await today(ctx)
      const back = lines.filter((l) => (l.sentQty ?? 0) > 0)
      await post(
        ctx,
        back.map((l) => ({
          ingredientId: l.ingredientId,
          qty: l.sentQty ?? 0,
          kind: 'transfer_in' as const,
          sourceId: id,
          lineKey: 'cancelled',
          unitCost: l.unitCostMicro ?? 0,
        })),
        day,
      )
      const valueFils = microToFils(
        back.reduce((s, l) => s + costOf(l.sentQty ?? 0, l.unitCostMicro ?? 0), 0),
      )
      if (valueFils !== 0) {
        await ctx.emit('stock.value_changed', {
          sourceId: ctx.newId(),
          kind: 'transfer_in',
          valueFils,
          businessDay: day,
        })
      }
    } else if (transfer.status !== 'requested') {
      throw conflict('transfer_state', 'This transfer can no longer be cancelled')
    }
    await set('cancelled')
  }
  await ctx.audit(`stock.transfer_${action}`, { entity: 'transfer', entityId: id })
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}
