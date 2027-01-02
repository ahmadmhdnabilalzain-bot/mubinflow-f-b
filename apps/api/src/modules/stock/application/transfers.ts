import type { EventPayload, Transfer } from '@mubinflow/contracts'
import { costOf, microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import { assertStorable } from './apart.ts'
import { loadBook } from './book.ts'
import { ingredientIndex } from './ingredients.ts'
import { post, requireInStock, today } from './movements.ts'
import { refuseUnderAge } from './under-age.ts'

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
  const refusals = new Map(
    (
      await ctx.tx
        .selectFrom('stock.transferRefusal')
        .select(['transferId', 'reason', 'photoFileIds', 'byName'])
        .where(
          'transferId',
          'in',
          rows.map((r) => r.id),
        )
        .orderBy('createdAt')
        .execute()
    ).map(({ transferId, ...r }) => [transferId, r]),
  )
  return rows.map((r) => ({
    refusal: refusals.get(r.id) ?? null,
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

/**
 * A store room is part of the same house as the outlet: what leaves it has arrived, without anybody confirming.
 * Only the server that runs the outlet writes the outlet's side. Elsewhere it happens when the rows get there.
 */
async function receiveFromStore(ctx: Ctx, transfer: Moving): Promise<void> {
  const to = ctx.inBranch(transfer.toBranchId)
  if (!(await runsThisBranch(to))) return
  if (!(await getBranch(ctx, transfer.fromBranchId)).venueTypes.includes('store')) return
  await moveTransfer(to, transfer.id, 'receive', [])
}

/** Takes goods out of this branch, at today's cost, and records what left. */
async function dispatch(ctx: Ctx, transferId: string, toBranchId: string, lines: Lines) {
  await requireInStock(ctx, lines)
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
      otherBranchId: toBranchId,
      valueFils: -valueFils,
      businessDay: day,
    })
  }
  // A branch with its own server raises this there, when the transfer arrives. From a store room nothing is to be
  // confirmed, so there is nothing to tell.
  const fromStore = (await getBranch(ctx)).venueTypes.includes('store')
  if (!fromStore && (await runsThisBranch(ctx.inBranch(toBranchId)))) {
    await announceSent(ctx, { id: transferId, toBranchId }, (await getBranch(ctx)).name)
  }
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
  // Asking another branch for bottles is paperwork; sending them is handling them.
  if (sending)
    await refuseUnderAge(
      ctx,
      lines.map((l) => l.ingredientId),
    )
  const id = ctx.newId()
  await ctx.tx
    .insertInto('stock.transfer')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      number: await ctx.nextNumber('stock.transfer'),
      fromBranchId: sending ? ctx.branch : input.otherBranchId,
      toBranchId: sending ? input.otherBranchId : ctx.branch,
      status: sending ? 'sent' : 'requested',
      note: input.note ?? null,
    })
    .execute()
  if (sending) {
    await dispatch(ctx, id, input.otherBranchId, lines)
    await receiveFromStore(ctx, { id, fromBranchId: ctx.branch, toBranchId: input.otherBranchId })
  } else {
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
    if (await runsThisBranch(ctx.inBranch(input.otherBranchId))) {
      await announceRequested(ctx, id, input.otherBranchId, (await getBranch(ctx)).name)
    }
  }
  await ctx.audit('stock.transfer_created', {
    entity: 'transfer',
    entityId: id,
    details: { direction: input.direction },
  })
  await ctx.live('stock', { branchId: null })
  return { id }
}

interface Moving {
  id: string
  fromBranchId: string
  toBranchId: string
}
type Line = { id: string; ingredientId: string; sentQty: number | null; unitCostMicro: number | null }

/**
 * Nothing was taken. The lines say so (received 0), and the goods go back onto the books of the sender: here when
 * this server runs that branch, otherwise when these rows reach the server that does.
 */
async function refuse(ctx: Ctx, transfer: Moving, lines: Line[]): Promise<void> {
  await ctx.tx
    .updateTable('stock.transferLine')
    .set({ receivedQty: 0 })
    .where('transferId', '=', transfer.id)
    .execute()
  await ctx.tx
    .updateTable('stock.transfer')
    .set({ status: 'cancelled' })
    .where('id', '=', transfer.id)
    .execute()
  const from = ctx.inBranch(transfer.fromBranchId)
  if (await runsThisBranch(from)) await takeBack(from, transfer.id, lines)
}

/** Puts refused goods back into the sender's stock, once. */
async function takeBack(ctx: Ctx, transferId: string, lines: Line[]): Promise<void> {
  await ctx.lock(`stock.transfer:${transferId}`)
  const done = await ctx.tx
    .selectFrom('stock.movement')
    .select('id')
    .where('sourceId', '=', transferId)
    .where('kind', '=', 'transfer_in')
    .where('lineKey', '=', 'returned')
    .limit(1)
    .executeTakeFirst()
  if (done) return
  const back = lines.filter((l) => (l.sentQty ?? 0) > 0)
  const day = await today(ctx)
  await post(
    ctx,
    back.map((l) => ({
      ingredientId: l.ingredientId,
      qty: l.sentQty ?? 0,
      kind: 'transfer_in' as const,
      sourceId: transferId,
      lineKey: 'returned',
      unitCost: l.unitCostMicro ?? 0,
    })),
    day,
  )
  const valueFils = microToFils(back.reduce((s, l) => s + costOf(l.sentQty ?? 0, l.unitCostMicro ?? 0), 0))
  if (valueFils !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: transferId,
      kind: 'transfer_in',
      valueFils,
      businessDay: day,
    })
  }
}

/**
 * Both servers can have changed a transfer while apart, and the later change of the header wins. The lines tell what
 * happened to the goods, so the header and the sender's stock are put right from them:
 * received something: received. Refused (received 0): cancelled, and the goods go back. Sent and no answer yet: sent,
 * even if a request for them was dropped in the meantime.
 */
export async function onTransfersArrived(ctx: Ctx, event: EventPayload<'sync.rows_arrived'>): Promise<void> {
  if (event.table === 'stock.transfer_refusal') return onRefusalsArrived(ctx, event.ids)
  if (event.table !== 'stock.transfer' && event.table !== 'stock.transfer_line') return
  const ids =
    event.table === 'stock.transfer'
      ? event.ids
      : (
          await ctx.tx
            .selectFrom('stock.transferLine')
            .select('transferId')
            .where('id', 'in', event.ids)
            .execute()
        ).map((l) => l.transferId)
  if (ids.length === 0) return
  const transfers = await ctx.tx
    .selectFrom('stock.transfer')
    .selectAll()
    .where('id', 'in', ids)
    .orderBy('id')
    .forUpdate()
    .execute()
  for (const transfer of transfers) {
    const lines = await ctx.tx
      .selectFrom('stock.transferLine')
      .selectAll()
      .where('transferId', '=', transfer.id)
      .execute()
    const from = ctx.inBranch(transfer.fromBranchId)
    const to = ctx.inBranch(transfer.toBranchId)
    const sends = await runsThisBranch(from)
    const receives = await runsThisBranch(to)
    // Only a branch of this transfer has anything to do.
    if (!sends && !receives) continue
    const sent = lines.filter((l) => (l.sentQty ?? 0) > 0)
    if (sent.length === 0) {
      if (sends && transfer.status === 'requested') {
        await announceRequested(ctx, transfer.id, transfer.fromBranchId, (await getBranch(to)).name)
      }
      continue
    }
    const answered = sent.every((l) => l.receivedQty !== null)
    const status = !answered ? 'sent' : sent.some((l) => (l.receivedQty ?? 0) > 0) ? 'received' : 'cancelled'
    if (sends && status !== transfer.status) {
      await ctx.tx.updateTable('stock.transfer').set({ status }).where('id', '=', transfer.id).execute()
    }
    if (sends && status === 'cancelled') await takeBack(from, transfer.id, lines)
    // A venue may not write alerts of another branch, so the receiving side raises its own.
    if (receives && status === 'sent') {
      if ((await getBranch(from)).venueTypes.includes('store')) await receiveFromStore(ctx, transfer)
      else await announceSent(ctx, transfer, (await getBranch(from)).name)
    }
    await ctx.live('stock', { branchId: null })
  }
}

async function onRefusalsArrived(ctx: Ctx, ids: readonly string[]): Promise<void> {
  const rows = await ctx.tx
    .selectFrom('stock.transferRefusal as r')
    .innerJoin('stock.transfer as t', 't.id', 'r.transferId')
    .select(['t.id', 't.fromBranchId', 't.toBranchId', 'r.reason'])
    .where('r.id', 'in', [...ids])
    .execute()
  for (const row of rows) {
    if (await runsThisBranch(ctx.inBranch(row.fromBranchId))) await announceRefused(ctx, row, row.reason)
  }
  await ctx.live('stock', { branchId: null })
}

const announceRequested = (ctx: Ctx, transferId: string, askedBranchId: string, branch: string) =>
  ctx.notify({
    kind: 'stock.transfer_requested',
    branchId: askedBranchId,
    params: { branch },
    link: '/stock/transfers',
    permission: 'stock.transfer',
    dedupeKey: `stock.transfer_requested:${transferId}`,
  })

const announceSent = (ctx: Ctx, transfer: { id: string; toBranchId: string }, branch: string) =>
  ctx.notify({
    kind: 'stock.transfer_sent',
    branchId: transfer.toBranchId,
    params: { branch },
    link: '/stock/transfers',
    permission: 'stock.transfer',
    dedupeKey: `stock.transfer_sent:${transfer.id}`,
  })

export interface Refusal {
  reason?: string | null | undefined
  photoFileIds: string[]
}

/** Keeps the receiving branch's reason and pictures, and tells the sending branch when this server runs it. */
async function recordRefusal(ctx: Ctx, transfer: Moving, refusal: Refusal): Promise<void> {
  if (!refusal.reason && refusal.photoFileIds.length === 0) return
  await ctx.tx
    .insertInto('stock.transferRefusal')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      transferId: transfer.id,
      refusedBranchId: transfer.toBranchId,
      reason: refusal.reason ?? '',
      photoFileIds: refusal.photoFileIds,
      byName: ctx.actor.name,
    })
    .execute()
  if (await runsThisBranch(ctx.inBranch(transfer.fromBranchId))) {
    await announceRefused(ctx, transfer, refusal.reason ?? '')
  }
}

const announceRefused = async (ctx: Ctx, transfer: Moving, reason: string) =>
  ctx.notify({
    kind: 'stock.transfer_refused',
    severity: 'warning',
    branchId: transfer.fromBranchId,
    params: { branch: (await getBranch(ctx, transfer.toBranchId)).name, reason },
    link: '/stock/transfers',
    permission: 'stock.transfer',
    dedupeKey: `stock.transfer_refused:${transfer.id}`,
  })

export async function moveTransfer(
  ctx: Ctx,
  id: string,
  action: 'send' | 'receive' | 'cancel',
  given: Lines,
  refusal: Refusal = { photoFileIds: [] },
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
    await refuseUnderAge(
      ctx,
      sending.map((l) => l.ingredientId),
    )
    await dispatch(ctx, id, transfer.toBranchId, sending)
    await set('sent')
    await receiveFromStore(ctx, transfer)
  } else if (action === 'receive') {
    if (transfer.status !== 'sent' || transfer.toBranchId !== ctx.branch) {
      throw conflict('transfer_state', 'This transfer cannot be received here')
    }
    const day = await today(ctx)
    const sent = lines.filter((l) => (l.sentQty ?? 0) > 0)
    await refuseUnderAge(
      ctx,
      sent.map((l) => l.ingredientId),
    )
    // Nothing of it was taken: the same as refusing it.
    if (sent.every((l) => given.find((g) => g.ingredientId === l.ingredientId)?.qty === 0)) {
      await refuse(ctx, transfer, lines)
      await recordRefusal(ctx, transfer, refusal)
      await ctx.audit('stock.transfer_cancel', { entity: 'transfer', entityId: id })
      await ctx.live('stock', { branchId: null })
      return { ok: true as const }
    }
    const arrived = sent.map((line) => ({
      line,
      qty: given.find((g) => g.ingredientId === line.ingredientId)?.qty ?? line.sentQty ?? 0,
    }))
    await assertStorable(
      ctx,
      arrived.filter((a) => a.qty > 0).map((a) => a.line.ingredientId),
    )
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
    // Everything that left comes off the way. What is not there when it is taken in is a difference, as at a count.
    const worth = (of: (a: (typeof arrived)[number]) => number) =>
      microToFils(arrived.reduce((s, a) => s + costOf(of(a), a.line.unitCostMicro ?? 0), 0))
    const valueFils = worth((a) => a.qty)
    const shortFils = worth((a) => a.line.sentQty ?? 0) - valueFils
    if (valueFils !== 0 || shortFils !== 0) {
      await ctx.emit('stock.value_changed', {
        sourceId: id,
        kind: 'transfer_in',
        valueFils,
        businessDay: day,
        ...(shortFils === 0 ? {} : { shortFils }),
      })
    }
    await set('received')
    if (arrived.some(({ line, qty }) => qty < (line.sentQty ?? 0)))
      await recordRefusal(ctx, transfer, refusal)
  } else if (transfer.status === 'requested') {
    // A request can be dropped by either side.
    await set('cancelled')
  } else if (transfer.status === 'sent') {
    // Goods that have left are closed by the branch they go to. With two servers, that is the only way that cannot
    // cross with a receipt made at the same time.
    const sender = transfer.fromBranchId === ctx.branch
    if (sender && !(await runsThisBranch(ctx.inBranch(transfer.toBranchId)))) {
      throw conflict(
        'transfer_away',
        'The other branch has its own server. Ask it to refuse the goods, then they come back here.',
      )
    }
    await refuse(ctx, transfer, lines)
    if (!sender) await recordRefusal(ctx, transfer, refusal)
  } else {
    throw conflict('transfer_state', 'This transfer can no longer be cancelled')
  }
  await ctx.audit(`stock.transfer_${action}`, { entity: 'transfer', entityId: id })
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}
