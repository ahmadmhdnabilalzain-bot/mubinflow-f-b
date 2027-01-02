/**
 * Payout statements: read the app's file, compare every order with our own, and enter the money in the books through
 * `payments.settled`. What the app took without agreeing to it stays owed to us in the books until it pays, or until
 * somebody accepts it.
 */
import type {
  BodyOf,
  channelsApi,
  Difference,
  DifferenceKind,
  ProfitRow,
  Statement,
  StatementColumn,
  StatementDetail,
} from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import { can } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import type { DB } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { expectedCost } from '../../stock/index.ts'
import { issueCreditNote } from '../../tax/index.ts'
import { orderCode } from '../domain/rules.ts'
import { compare, expectedCommission, type OurOrder, readDay, readRow } from '../domain/statement.ts'
import { refunded } from './orders.ts'
import { type Account, type AppOrderRow, account, stableId, toAccount } from './shared.ts'

type StatementRow = Selectable<DB['channels.statement']>
type DifferenceRow = Selectable<DB['channels.difference']>

export async function accounts(ctx: Ctx) {
  const branches = new Map((await listBranches(ctx)).map((b) => [b.id, b.name]))
  const rows = await ctx.tx.selectFrom('channels.app').selectAll().orderBy('name').execute()
  return rows.map((row) => ({
    id: row.id,
    branchName: branches.get(row.branchId) ?? '',
    app: toAccount(row).app,
    name: row.name,
    columns: row.statementColumns as Partial<Record<StatementColumn, string>>,
  }))
}

const appName = async (ctx: Ctx, id: string) =>
  (await ctx.tx.selectFrom('channels.app').select('name').where('id', '=', id).executeTakeFirst())?.name ?? ''

async function toStatement(ctx: Ctx, row: StatementRow): Promise<Statement> {
  const { orders } = await ctx.tx
    .selectFrom('channels.statementLine')
    .select((eb) => eb.fn.count<number>('appOrderId').as('orders'))
    .where('statementId', '=', row.id)
    .executeTakeFirstOrThrow()
  const { claim } = await ctx.tx
    .selectFrom('channels.difference')
    .select((eb) => eb.fn.sum<string>('claimFils').as('claim'))
    .where('statementId', '=', row.id)
    .where('state', '=', 'open')
    .executeTakeFirstOrThrow()
  return {
    id: row.id,
    appId: row.appId,
    appName: await appName(ctx, row.appId),
    fileName: row.fileName,
    paidOn: row.paidOn,
    from: row.fromDay,
    to: row.toDay,
    orders: Number(orders),
    netFils: Number(row.netFils),
    receivedFils: row.receivedFils === null ? null : Number(row.receivedFils),
    claimFils: Number(claim ?? 0),
    bookedAt: row.bookedAt,
  }
}

export async function statements(ctx: Ctx): Promise<Statement[]> {
  const rows = await ctx.tx
    .selectFrom('channels.statement')
    .selectAll()
    .orderBy('paidOn', 'desc')
    .orderBy('id', 'desc')
    .limit(100)
    .execute()
  return Promise.all(rows.map((r) => toStatement(ctx, r)))
}

const toDifference = (row: DifferenceRow, reversible: Set<string>): Difference => ({
  id: row.id,
  statementId: row.statementId,
  kind: row.kind as DifferenceKind,
  ref: row.ref,
  orderDay: row.orderDay,
  expectedFils: row.expectedFils,
  actualFils: row.actualFils,
  claimFils: row.claimFils,
  state: row.state as Difference['state'],
  canReverse:
    row.state === 'open' &&
    row.kind === 'refund' &&
    row.appOrderId !== null &&
    reversible.has(row.appOrderId),
})

export async function statement(ctx: Ctx, id: string): Promise<StatementDetail> {
  const row = await ctx.tx
    .selectFrom('channels.statement')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Statement')
  const differences = await ctx.tx
    .selectFrom('channels.difference')
    .selectAll()
    .where('statementId', '=', id)
    .orderBy('orderDay')
    .orderBy('ref')
    .orderBy('kind')
    .execute()
  const ids = differences.map((d) => d.appOrderId).filter((d): d is string => d !== null)
  const orders = ids.length
    ? await ctx.tx
        .selectFrom('channels.appOrder')
        .select(['id', 'invoiceId', 'totalFils'])
        .where('id', 'in', ids)
        .execute()
    : []
  // A credit note for the whole sale only makes sense when the whole sale was refunded.
  const reversible = new Set(
    orders
      .filter(
        (o) =>
          row.bookedAt &&
          o.invoiceId &&
          differences.some((d) => d.appOrderId === o.id && d.claimFils >= o.totalFils),
      )
      .map((o) => o.id),
  )
  return {
    ...(await toStatement(ctx, row)),
    commissionFils: Number(row.commissionFils),
    commissionVatFils: Number(row.commissionVatFils),
    differences: differences.map((d) => toDifference(d, reversible)),
  }
}

/** Money and commission already cleared for an order by earlier statements. */
async function settled(ctx: Ctx, orderIds: string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('channels.statementLine')
    .select(['appOrderId', 'netFils', 'feeFils', 'feeVatFils'])
    .where('appOrderId', 'in', orderIds)
    .execute()
  const sums = new Map<string, number>()
  for (const r of rows) {
    const id = r.appOrderId as string
    sums.set(id, (sums.get(id) ?? 0) + r.netFils + r.feeFils + r.feeVatFils)
  }
  return sums
}

async function ourOrders(
  ctx: Ctx,
  app: Account,
  codes: string[],
  period: { from: string | null; to: string | null },
) {
  const rows = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('appId', '=', app.id)
    .where('state', '<>', 'rejected')
    .where((eb) =>
      eb.or([
        eb('code', 'in', codes),
        eb('ref', 'in', codes),
        eb.and([
          eb('businessDay', '>=', period.from ?? '9999-01-01'),
          eb('businessDay', '<=', period.to ?? '0001-01-01'),
        ]),
      ]),
    )
    .orderBy('placedAt')
    .execute()
  const cleared = await settled(
    ctx,
    rows.map((r) => r.id),
  )
  return rows.map((row): OurOrder => {
    const cancelled = row.state === 'cancelled'
    return {
      id: row.id,
      ref: row.ref,
      code: row.code,
      day: row.businessDay,
      totalFils: cancelled ? 0 : row.totalFils,
      discountFils: cancelled ? 0 : row.discountFils,
      settledFils: cleared.get(row.id) ?? 0,
      cancelled,
    }
  })
}

export async function readStatement(
  ctx: Ctx,
  input: BodyOf<typeof channelsApi.readStatement>,
): Promise<StatementDetail> {
  const app = await account(ctx, input.appId)
  await ctx.lock(`channels.statement:${app.id}`)
  let rows: (ReturnType<typeof readRow> & { day: string | null })[]
  try {
    rows = input.rows
      .map((r) => ({ ...readRow(r), day: readDay(r.date) }))
      .filter((r) => r.ref !== '' || r.netFils !== 0)
  } catch {
    throw invalid('statement_amount', 'An amount in the file could not be read')
  }
  if (rows.length === 0) throw invalid('statement_empty', 'There is nothing in the file')
  const days = rows
    .map((r) => r.day)
    .filter((d): d is string => d !== null)
    .sort()
  const period = { from: days[0] ?? null, to: days.at(-1) ?? null }
  const net = rows.reduce((s, r) => s + r.netFils, 0)

  // The same file twice would count everything twice.
  const same = await ctx.tx
    .selectFrom('channels.statement')
    .select('id')
    .where('appId', '=', app.id)
    .where('paidOn', '=', input.paidOn)
    .where('netFils', '=', net)
    .executeTakeFirst()
  if (same) throw conflict('statement_exists', 'This statement was already read')

  const orders = await ourOrders(
    ctx,
    app,
    [...new Set(rows.map((r) => r.ref).filter(Boolean))].map(orderCode),
    period,
  )
  const result = compare(rows, orders, app.terms, period)
  const id = ctx.newId()
  const fees = result.lines.reduce((s, l) => s + l.feeFils, 0)
  const feeVat = result.lines.reduce((s, l) => s + l.feeVatFils, 0)
  await ctx.tx
    .insertInto('channels.statement')
    .values({
      id,
      companyId: ctx.companyId,
      appId: app.id,
      forBranchId: app.branchId,
      fileName: input.fileName,
      paidOn: input.paidOn,
      fromDay: period.from,
      toDay: period.to,
      netFils: net,
      receivedFils: input.receivedFils ?? null,
      commissionFils: fees,
      commissionVatFils: feeVat,
    })
    .execute()
  for (const [position, line] of result.lines.entries()) {
    await ctx.tx
      .insertInto('channels.statementLine')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        statementId: id,
        position,
        ref: line.ref,
        appOrderId: line.orderId,
        netFils: line.netFils,
        feeFils: line.feeFils,
        feeVatFils: line.feeVatFils,
      })
      .execute()
  }
  const findings = [...result.findings]
  // What the statement is worth with every order counted once.
  const counted = result.lines.reduce((s, l) => s + l.netFils, 0)
  const received = input.receivedFils ?? null
  if (received !== null && received !== counted && received !== net) {
    findings.push({
      kind: 'bank_differs',
      ref: null,
      orderId: null,
      day: null,
      expectedFils: counted,
      actualFils: received,
      claimFils: Math.max(0, counted - received),
    })
  }
  for (const f of findings) {
    await ctx.tx
      .insertInto('channels.difference')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        statementId: id,
        kind: f.kind,
        ref: f.ref,
        appOrderId: f.orderId,
        orderDay: f.day,
        expectedFils: f.expectedFils,
        actualFils: f.actualFils,
        claimFils: f.claimFils,
      })
      .execute()
  }
  await ctx.tx
    .updateTable('channels.app')
    .set({ statementColumns: json(input.columns) })
    .where('id', '=', app.id)
    .execute()
  await ctx.audit('channels.statement_read', {
    entity: 'statement',
    entityId: id,
    details: { app: app.name, paidOn: input.paidOn, netFils: net },
  })
  await ctx.live('channels')
  return statement(ctx, id)
}

const lockStatement = async (ctx: Ctx, id: string) => {
  const row = await ctx.tx
    .selectFrom('channels.statement')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Statement')
  return row
}

export async function removeStatement(ctx: Ctx, id: string): Promise<void> {
  const row = await lockStatement(ctx, id)
  if (row.bookedAt) throw conflict('statement_booked', 'This statement is already in the books')
  await ctx.tx.deleteFrom('channels.statement').where('id', '=', id).execute()
  await ctx.audit('channels.statement_removed', {
    entity: 'statement',
    entityId: id,
    details: { fileName: row.fileName },
  })
  await ctx.live('channels')
}

/** The payment numbers of app sales: the ledger takes the money off what apps owe because of them. */
async function paymentIds(ctx: Ctx, appId: string, orderIds: (string | null)[]): Promise<string[]> {
  const ids = orderIds.filter((i): i is string => i !== null)
  const found = ids.length
    ? await ctx.tx
        .selectFrom('channels.appOrder')
        .select('paymentId')
        .where('id', 'in', ids)
        .where('invoiceId', 'is not', null)
        .execute()
    : []
  if (found.length > 0) return found.map((f) => f.paymentId)
  const any = await ctx.tx
    .selectFrom('channels.appOrder')
    .select('paymentId')
    .where('appId', '=', appId)
    .where('invoiceId', 'is not', null)
    .limit(1)
    .executeTakeFirst()
  if (!any) throw invalid('statement_no_sales', 'There are no sales of this app in the books yet')
  return [any.paymentId]
}

export async function bookStatement(ctx: Ctx, id: string): Promise<StatementDetail> {
  const row = await lockStatement(ctx, id)
  if (row.bookedAt) throw conflict('statement_booked', 'This statement is already in the books')
  const lines = await ctx.tx
    .selectFrom('channels.statementLine')
    .selectAll()
    .where('statementId', '=', id)
    .execute()
  const counted = lines.reduce((s, l) => s + l.netFils, 0)
  const net = row.receivedFils === null ? counted : Number(row.receivedFils)
  const fee = lines.reduce((s, l) => s + l.feeFils, 0)
  const feeVat = lines.reduce((s, l) => s + l.feeVatFils, 0)
  await ctx.emit('payments.settled', {
    settlementId: id,
    provider: await appName(ctx, row.appId),
    date: row.paidOn,
    // Only what clears our sales comes off what the app owes. Money above that shows as not adding up.
    grossFils: Math.min(net, counted) + fee + feeVat,
    feeFils: fee,
    feeVatFils: feeVat,
    netFils: net,
    paymentIds: await paymentIds(
      ctx,
      row.appId,
      lines.map((l) => l.appOrderId),
    ),
  })
  await ctx.tx
    .updateTable('channels.statement')
    .set({ bookedAt: ctx.now.toISOString(), bookedBy: ctx.actor.kind === 'user' ? ctx.actor.id : null })
    .where('id', '=', id)
    .execute()
  // What this one paid of earlier claims.
  const orderIds = lines.map((l) => l.appOrderId).filter((i): i is string => i !== null)
  if (orderIds.length > 0) {
    const cleared = await settled(ctx, orderIds)
    const orders = await ctx.tx
      .selectFrom('channels.appOrder')
      .select(['id', 'totalFils'])
      .where('id', 'in', orderIds)
      .execute()
    const paidUp = orders.filter((o) => (cleared.get(o.id) ?? 0) >= o.totalFils - 2).map((o) => o.id)
    if (paidUp.length > 0) {
      await ctx.tx
        .updateTable('channels.difference')
        .set({ state: 'paid' })
        .where('appOrderId', 'in', paidUp)
        .where('statementId', '<>', id)
        .where('state', '=', 'open')
        .execute()
    }
  }
  await ctx.audit('channels.statement_booked', {
    entity: 'statement',
    entityId: id,
    details: { netFils: net, feeFils: fee },
  })
  await ctx.live('channels')
  return statement(ctx, id)
}

async function openDifference(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('channels.difference')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Difference')
  if (row.state !== 'open') throw conflict('difference_done', 'This was already dealt with')
  const statement = await lockStatement(ctx, row.statementId)
  if (!statement.bookedAt) throw conflict('statement_not_booked', 'Enter the statement into the books first')
  return { row, statement }
}

/** The app is right, or arguing is not worth it: what it kept becomes a cost. */
export async function acceptDifference(ctx: Ctx, id: string): Promise<void> {
  const { row, statement: paid } = await openDifference(ctx, id)
  const amount = row.claimFils
  // A charge for no order of ours is still money the books show the app owing.
  if (amount > 0) {
    const isVat = row.kind === 'vat_differs'
    const branch = await getBranch(ctx, paid.forBranchId)
    await ctx.emit('payments.settled', {
      settlementId: row.id,
      provider: await appName(ctx, paid.appId),
      date: businessDay(ctx.now, branch.closingHour),
      grossFils: amount,
      feeFils: isVat ? 0 : amount,
      feeVatFils: isVat ? amount : 0,
      netFils: 0,
      paymentIds: await paymentIds(ctx, paid.appId, [row.appOrderId]),
    })
  }
  if (amount > 0 && row.appOrderId) {
    const isVat = row.kind === 'vat_differs'
    // So that a later statement does not count it as still owed.
    await ctx.tx
      .insertInto('channels.statementLine')
      .values({
        id: await stableId(ctx, 'accepted', row.id),
        companyId: ctx.companyId,
        statementId: row.statementId,
        position: -1,
        ref: row.ref ?? '',
        appOrderId: row.appOrderId,
        netFils: 0,
        feeFils: isVat ? 0 : amount,
        feeVatFils: isVat ? amount : 0,
      })
      .execute()
  }
  await ctx.tx.updateTable('channels.difference').set({ state: 'accepted' }).where('id', '=', id).execute()
  await ctx.audit('channels.difference_accepted', {
    entity: 'statement',
    entityId: paid.id,
    details: { kind: row.kind, ref: row.ref, fils: amount },
  })
  await ctx.live('channels')
}

/** The whole order was refunded to the guest: the sale is reversed with a credit note. */
export async function reverseSale(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('channels.difference')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row?.appOrderId) throw notFound('Difference')
  if (row.state !== 'open' || row.kind !== 'refund')
    throw conflict('difference_done', 'This was already dealt with')
  const paid = await lockStatement(ctx, row.statementId)
  if (!paid.bookedAt) throw conflict('statement_not_booked', 'Enter the statement into the books first')
  const order = (await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('id', '=', row.appOrderId)
    .executeTakeFirst()) as AppOrderRow | undefined
  if (!order?.invoiceId || order.branchId !== ctx.branch) throw notFound('Order')
  const app = await account(ctx, order.appId)
  if (row.claimFils < order.totalFils)
    throw conflict('refund_partly', 'Only part of this order was refunded. Accept it as a cost instead')
  const note = await issueCreditNote(ctx, { invoiceId: order.invoiceId, reason: `Refunded by ${app.name}` })
  await refunded(ctx, order, app, note.totals.totalFils, note.id)
  // No longer a sale: not in the profit figures, and not expected on a later statement.
  await ctx.tx
    .updateTable('channels.appOrder')
    .set({ state: 'cancelled', reason: 'refunded', closedAt: ctx.now.toISOString() })
    .where('id', '=', order.id)
    .execute()
  await ctx.tx
    .updateTable('channels.difference')
    .set({ state: 'reversed' })
    .where('statementId', '=', row.statementId)
    .where('appOrderId', '=', order.id)
    .where('state', '=', 'open')
    .execute()
  await ctx.audit('channels.sale_reversed', {
    entity: 'app_order',
    entityId: order.id,
    details: { app: app.name, code: order.code },
  })
  await ctx.live('channels')
}

export async function profit(ctx: Ctx, query: { from: string; to: string }): Promise<ProfitRow[]> {
  const orders = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('businessDay', '>=', query.from)
    .where('businessDay', '<=', query.to)
    .where('invoiceId', 'is not', null)
    .where('state', 'in', ['ready', 'handed_over', 'accepted'])
    .execute()
  const rows = orders.filter((o) => can(ctx.actor, 'channels.money', o.branchId))
  const apps = (await ctx.tx.selectFrom('channels.app').selectAll().orderBy('name').execute()).map(toAccount)
  const ids = rows.map((r) => r.id)
  const lines = ids.length
    ? await ctx.tx
        .selectFrom('channels.statementLine')
        .select(['appOrderId', 'feeFils'])
        .where('appOrderId', 'in', ids)
        .execute()
    : []
  const booked = new Map<string, number>()
  for (const l of lines)
    booked.set(l.appOrderId as string, (booked.get(l.appOrderId as string) ?? 0) + l.feeFils)
  const ads = await ctx.tx
    .selectFrom('channels.adSpend')
    .select((eb) => ['appId', eb.fn.sum<string>('amountFils').as('fils')])
    .where('day', '>=', query.from)
    .where('day', '<=', query.to)
    .groupBy('appId')
    .execute()
  const adsOf = new Map(ads.map((a) => [a.appId, Number(a.fils)]))
  const out: ProfitRow[] = []
  for (const app of apps) {
    const own = rows.filter((r) => r.appId === app.id)
    // Advertising with nothing sold is a loss that has to show.
    if (own.length === 0 && !adsOf.get(app.id)) continue
    const total: ProfitRow = {
      appId: app.id,
      appName: app.name,
      orders: own.length,
      salesFils: 0,
      discountFils: 0,
      commissionFils: 0,
      packagingFils: own.length * app.rules.packagingFils,
      foodFils: 0,
      adsFils: adsOf.get(app.id) ?? 0,
      profitFils: 0,
      costIncomplete: false,
    }
    for (const row of own) {
      total.salesFils += row.netFils ?? 0
      total.discountFils += row.discountFils
      // What the statement showed, and until then what the contract says.
      total.commissionFils += booked.get(row.id) ?? expectedCommission(app.terms, row)
      const cost = await expectedCost(
        ctx.inBranch(row.branchId),
        row.sold as Parameters<typeof expectedCost>[1],
      )
      total.foodFils += cost.costFils
      total.costIncomplete ||= cost.lines.some((l) => l.incomplete)
    }
    total.profitFils =
      total.salesFils - total.commissionFils - total.packagingFils - total.foodFils - total.adsFils
    out.push(total)
  }
  return out
}
