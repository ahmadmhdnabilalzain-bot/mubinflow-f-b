/**
 * A supplier's page without an account: their own orders and prices, and what they send back. Everything they send is
 * a proposal that somebody here accepts or declines. One supplier never sees anything of another's.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type {
  PortalChangeInput,
  PortalPricesInput,
  SupplierLink,
  SupplierPortal,
  SupplierSubmission,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile, saveFile } from '../../../platform/files.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { getCompany, listBranches } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { priceOfPacks } from '../domain/amounts.ts'
import { canRead, startReading } from './drafts.ts'
import { buyingSettings } from './orders.ts'
import { getSupplier, insertPrice } from './suppliers.ts'

const ORDERS_SHOWN = 30
const UNUSED_DAYS = 90
/** Somebody with the link cannot pile up more than this before it is looked at. */
const MOST_WAITING = 40

export async function makeSupplierLink(ctx: Ctx, supplierId: string): Promise<{ url: string }> {
  await getSupplier(ctx, supplierId)
  await ctx.lock(`purchasing.link:${supplierId}`)
  await revokeSupplierLink(ctx, supplierId)
  const id = ctx.newId()
  const key = randomBytes(24).toString('base64url')
  await ctx.tx
    .insertInto('purchasing.supplierLink')
    .values({
      id,
      companyId: ctx.companyId,
      supplierId,
      linkHash: hashToken(key),
      createdAt: ctx.now.toISOString(),
      createdByName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('purchasing.supplier_link_made', { entity: 'supplier', entityId: supplierId })
  await ctx.live('purchasing', { branchId: null })
  // Shown this once: what is kept cannot be turned back into it.
  return { url: `${ctx.services.guestUrl()}/supplier/${id}.${key}` }
}

export async function revokeSupplierLink(ctx: Ctx, supplierId: string) {
  await ctx.tx
    .updateTable('purchasing.supplierLink')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('supplierId', '=', supplierId)
    .where('revokedAt', 'is', null)
    .execute()
  await ctx.live('purchasing', { branchId: null })
  return { ok: true as const }
}

/** Ended by itself: its supplier was switched off, or nobody has used it for a long time. */
const ended = (
  ctx: { now: Date },
  link: { createdAt: string; lastUsedAt: string | null; endedAt: string | null },
) =>
  link.endedAt !== null ||
  ctx.now.getTime() - new Date(link.lastUsedAt ?? link.createdAt).getTime() > UNUSED_DAYS * 86_400_000

export async function supplierLink(ctx: Ctx, supplierId: string): Promise<SupplierLink> {
  const row = await ctx.tx
    .selectFrom('purchasing.supplierLink')
    .select(['createdAt', 'createdByName', 'openedAt', 'lastUsedAt', 'endedAt'])
    .where('supplierId', '=', supplierId)
    .where('revokedAt', 'is', null)
    .executeTakeFirst()
  if (!row) return { active: null }
  const { createdAt, createdByName, openedAt } = row
  return { active: { createdAt, createdByName, openedAt, ended: ended(ctx, row) } }
}

interface Holder {
  linkId: string
  supplierId: string
}

/** Runs work for whoever holds a live link. Anything else is not found, whatever is wrong with it. */
async function byLink<T>(
  services: Services,
  token: string,
  work: (c: Ctx, holder: Holder) => Promise<T>,
): Promise<T> {
  const [id = '', key = ''] = token.split('.')
  const row =
    z.uuid().safeParse(id).success && !(await followsCloud(services))
      ? await withSystem(services.db, (tx) =>
          tx
            .selectFrom('purchasing.supplierLink as l')
            .innerJoin('purchasing.supplier as s', 's.id', 'l.supplierId')
            .select([
              'l.companyId',
              'l.supplierId',
              'l.linkHash',
              'l.createdAt',
              'l.lastUsedAt',
              'l.endedAt',
              's.status',
            ])
            .where('l.id', '=', id)
            .where('l.revokedAt', 'is', null)
            .executeTakeFirst(),
        )
      : undefined
  const [expected, actual] = [Buffer.from(row?.linkHash ?? ''), Buffer.from(hashToken(key))]
  if (!row || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw notFound('Page')
  }
  // Said only to somebody who holds the right secret.
  if (row.status !== 'active' || ended({ now: services.clock.now() }, row)) {
    throw conflict('link_ended', 'This link has ended. Ask the restaurant to send you a new one')
  }
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Supplier' }
  return runAs(services, { companyId: row.companyId, branchId: null, actor }, async (c) => {
    // Written at most once a day: the page is read again and again.
    const dayAgo = new Date(c.now.getTime() - 86_400_000).toISOString()
    await c.tx
      .updateTable('purchasing.supplierLink')
      .set({ lastUsedAt: c.now.toISOString() })
      .where('id', '=', id)
      .where((eb) => eb.or([eb('lastUsedAt', 'is', null), eb('lastUsedAt', '<', dayAgo)]))
      .execute()
    return work(c, { linkId: id, supplierId: row.supplierId })
  })
}

const ordersOf = (ctx: Ctx, supplierId: string) =>
  ctx.tx
    .selectFrom('purchasing.order')
    .select(['id', 'branchId', 'number', 'status', 'expectedOn', 'note', 'createdAt'])
    .where('supplierId', '=', supplierId)
    // What still waits for the manager here is not the supplier's business.
    .where('status', 'not in', ['awaiting_approval'])

async function view(ctx: Ctx, { supplierId }: Holder): Promise<SupplierPortal> {
  const supplier = await getSupplier(ctx, supplierId)
  const branches = new Map((await listBranches(ctx)).map((b) => [b.id, b.name]))
  const orders = await ordersOf(ctx, supplierId).orderBy('createdAt', 'desc').limit(ORDERS_SHOWN).execute()
  const lines = orders.length
    ? await ctx.tx
        .selectFrom('purchasing.orderLine')
        .select(['id', 'orderId', 'ingredientName', 'ingredientNameAr', 'packName', 'packs'])
        .where(
          'orderId',
          'in',
          orders.map((o) => o.id),
        )
        .orderBy('position')
        .execute()
    : []
  const sent = await ctx.tx
    .selectFrom('purchasing.supplierSubmission')
    .select(['id', 'createdAt', 'kind', 'orderId', 'status', 'reference', 'reason'])
    .where('supplierId', '=', supplierId)
    .orderBy('createdAt', 'desc')
    .limit(ORDERS_SHOWN)
    .execute()
  const prices = await ctx.tx
    .selectFrom('purchasing.price')
    .distinctOn(['ingredientId', 'packName'])
    .select(['ingredientId', 'packName', 'packQty', 'priceFils'])
    .where('supplierId', '=', supplierId)
    .orderBy('ingredientId')
    .orderBy('packName')
    .orderBy('recordedAt', 'desc')
    .execute()
  const named = new Map(
    (
      await ingredientIndex(
        ctx,
        prices.map((p) => p.ingredientId),
      )
    ).map((i) => [i.id, i]),
  )
  const confirmed = new Set(sent.filter((s) => s.kind === 'confirm').map((s) => s.orderId))
  const ar = supplier.orderLanguage === 'ar'
  const linesOf = Map.groupBy(lines, (l) => l.orderId)
  return {
    companyName: (await getCompany(ctx)).name,
    supplierName: (ar && supplier.nameAr) || supplier.name,
    orders: orders.map((o) => ({
      id: o.id,
      number: o.number,
      branchName: branches.get(o.branchId) ?? '',
      status: o.status as SupplierPortal['orders'][number]['status'],
      expectedOn: o.expectedOn,
      note: o.note,
      confirmed: confirmed.has(o.id),
      lines: (linesOf.get(o.id) ?? []).map((l) => ({
        id: l.id,
        name: (ar && l.ingredientNameAr) || l.ingredientName,
        packName: l.packName,
        packs: l.packs,
      })),
    })),
    prices: prices.flatMap((p) => {
      const item = named.get(p.ingredientId)
      return item ? [{ ...p, name: (ar && item.nameAr) || item.name }] : []
    }),
    sent: sent.map((s) => ({
      id: s.id,
      at: s.createdAt,
      kind: s.kind as SupplierSubmission['kind'],
      status: s.status as SupplierSubmission['status'],
      reference: s.reference,
      reason: s.reason,
    })),
  }
}

export const openPortal = (ctx: PublicCtx, token: string) =>
  byLink(ctx.services, token, async (c, holder) => {
    await c.tx
      .updateTable('purchasing.supplierLink')
      .set({ openedAt: c.now.toISOString() })
      .where('id', '=', holder.linkId)
      .where('openedAt', 'is', null)
      .execute()
    return view(c, holder)
  })

interface Sent {
  kind: SupplierSubmission['kind']
  orderId?: string | null | undefined
  fileId?: string | null
  reference?: string | null | undefined
  note?: string | null | undefined
  lines?: unknown[]
  expectedOn?: string | null | undefined
  status?: 'new' | 'accepted'
}

/** Whether one more may be sent, about this order. Holds the supplier's lock until the transaction ends. */
async function mayRecord(ctx: Ctx, holder: Holder, orderId: string | null | undefined): Promise<void> {
  await ctx.lock(`purchasing.portal:${holder.supplierId}`)
  const waiting = await ctx.tx
    .selectFrom('purchasing.supplierSubmission')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('supplierId', '=', holder.supplierId)
    .where('status', '=', 'new')
    .executeTakeFirstOrThrow()
  if (Number(waiting.n) >= MOST_WAITING) {
    throw conflict('portal_full', 'Too much is waiting to be looked at. Please call us')
  }
  if (orderId) {
    const own = await ordersOf(ctx, holder.supplierId).where('id', '=', orderId).executeTakeFirst()
    if (!own) throw notFound('Order')
  }
}

async function record(ctx: Ctx, holder: Holder, sent: Sent): Promise<void> {
  await mayRecord(ctx, holder, sent.orderId)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.supplierSubmission')
    .values({
      id,
      companyId: ctx.companyId,
      supplierId: holder.supplierId,
      linkId: holder.linkId,
      createdAt: ctx.now.toISOString(),
      kind: sent.kind,
      orderId: sent.orderId ?? null,
      fileId: sent.fileId ?? null,
      reference: sent.reference ?? null,
      note: sent.note ?? null,
      lines: json(sent.lines ?? []),
      expectedOn: sent.expectedOn ?? null,
      status: sent.status ?? 'new',
    })
    .execute()
  const supplier = await getSupplier(ctx, holder.supplierId)
  await ctx.notify({
    kind: 'purchasing.supplier_sent',
    branchId: null,
    params: { supplier: supplier.name },
    link: '/purchasing/from-suppliers',
    permission: 'purchasing.order',
    dedupeKey: `purchasing.supplier_sent:${id}`,
  })
  await ctx.live('purchasing', { branchId: null })
}

export const portalConfirm = (ctx: PublicCtx, token: string, orderId: string) =>
  byLink(ctx.services, token, async (c, holder) => {
    const before = await c.tx
      .selectFrom('purchasing.supplierSubmission')
      .select('id')
      .where('supplierId', '=', holder.supplierId)
      .where('orderId', '=', orderId)
      .where('kind', '=', 'confirm')
      .executeTakeFirst()
    // A yes needs no answer from us.
    if (!before) await record(c, holder, { kind: 'confirm', orderId, status: 'accepted' })
    return view(c, holder)
  })

export const portalChange = (ctx: PublicCtx, token: string, input: z.output<typeof PortalChangeInput>) =>
  byLink(ctx.services, token, async (c, holder) => {
    const own = await c.tx
      .selectFrom('purchasing.orderLine')
      .select('id')
      .where('orderId', '=', input.orderId)
      .execute()
    const ids = new Set(own.map((l) => l.id))
    if (input.lines.some((l) => !ids.has(l.orderLineId))) throw notFound('Order line')
    if (input.lines.length === 0 && !input.expectedOn) {
      throw invalid('nothing_to_change', 'Say what should be different')
    }
    await record(c, holder, { kind: 'change', ...input })
    return view(c, holder)
  })

export const portalPrices = (ctx: PublicCtx, token: string, input: z.output<typeof PortalPricesInput>) =>
  byLink(ctx.services, token, async (c, holder) => {
    const known = await c.tx
      .selectFrom('purchasing.price')
      .select(['ingredientId', 'packName', 'packQty'])
      .where('supplierId', '=', holder.supplierId)
      .orderBy('createdAt')
      .orderBy('id')
      .execute()
    // The pack as it is now: the manager is shown a price, so the amount it buys is not theirs to change.
    const theirs = new Map(known.map((p) => [`${p.ingredientId}:${p.packName}`, Number(p.packQty)]))
    // Only things on their own list: they learn nothing about what else we buy.
    if (input.lines.some((l) => theirs.get(`${l.ingredientId}:${l.packName}`) !== l.packQty)) {
      throw notFound('Price')
    }
    await record(c, holder, { kind: 'prices', lines: input.lines, note: input.note })
    return view(c, holder)
  })

/** A delivery note or a bill as a file, sent with what it is about. */
export const portalFile = (
  services: Services,
  token: string,
  sent: {
    kind: 'delivery_note' | 'bill'
    orderId: string | null
    reference: string | null
    note: string | null
    file: { data: Buffer; mime: string; name: string }
  },
) =>
  byLink(services, token, async (c, holder) => {
    if (!/^(image\/|application\/pdf$)/.test(sent.file.mime)) {
      throw invalid('portal_file_type', 'Send a photo or a PDF')
    }
    // Before anything is written to disk, which no rollback takes back.
    await mayRecord(c, holder, sent.orderId)
    const { id } = await saveFile(c, { ...sent.file, origin: 'document', isPublic: false })
    // Somebody's papers: only those who see buying may open them.
    await protectFile(c, id, 'purchasing.view')
    await record(c, holder, { ...sent, fileId: id })
    return { ok: true as const }
  })

export async function submissions(ctx: Ctx): Promise<SupplierSubmission[]> {
  const rows = await ctx.tx
    .selectFrom('purchasing.supplierSubmission as m')
    .innerJoin('purchasing.supplier as s', 's.id', 'm.supplierId')
    .leftJoin('purchasing.order as o', 'o.id', 'm.orderId')
    .selectAll('m')
    .select(['s.name as supplierName', 's.nameAr as supplierNameAr', 'o.number as orderNumber'])
    // A plain confirmation is news, not something to decide.
    .where('m.kind', '!=', 'confirm')
    .orderBy((eb) => eb('m.status', '=', 'new'), 'desc')
    .orderBy('m.createdAt', 'desc')
    .limit(100)
    .execute()
  const orderLines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select(['id', 'ingredientName', 'packName', 'packs'])
    .where('orderId', 'in', rows.flatMap((r) => (r.orderId ? [r.orderId] : [])).concat(ctx.newId()))
    .execute()
  const line = new Map(orderLines.map((l) => [l.id, l]))
  const prices = rows.flatMap((r) =>
    r.kind === 'prices' ? (r.lines as unknown as z.output<typeof PortalPricesInput>['lines']) : [],
  )
  const names = new Map(
    (
      await ingredientIndex(
        ctx,
        prices.map((p) => p.ingredientId),
      )
    ).map((i) => [i.id, i.name]),
  )
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt,
    kind: r.kind as SupplierSubmission['kind'],
    status: r.status as SupplierSubmission['status'],
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    supplierNameAr: r.supplierNameAr,
    orderNumber: r.orderNumber,
    fileId: r.fileId,
    reference: r.reference,
    note: r.note,
    reason: r.reason,
    expectedOn: r.expectedOn,
    changes: (r.kind === 'change'
      ? (r.lines as unknown as { orderLineId: string; packs: number }[])
      : []
    ).map((c) => ({
      name: line.get(c.orderLineId)?.ingredientName ?? '',
      packName: line.get(c.orderLineId)?.packName ?? '',
      was: line.get(c.orderLineId)?.packs ?? 0,
      now: c.packs,
    })),
    prices: (r.kind === 'prices'
      ? (r.lines as unknown as z.output<typeof PortalPricesInput>['lines'])
      : []
    ).map((p) => ({ name: names.get(p.ingredientId) ?? '', packName: p.packName, priceFils: p.priceFils })),
  }))
}

/** Takes a proposal over, or says no. A bill becomes a draft to check, in the branch of its order or the one open. */
export async function answerSubmission(
  ctx: Ctx,
  id: string,
  answer: { accept: boolean; reason?: string | null | undefined },
): Promise<{ draftId: string | null }> {
  const row = await ctx.tx
    .selectFrom('purchasing.supplierSubmission')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Submission')
  if (row.status !== 'new') throw conflict('submission_answered', 'This was already answered')
  // Yes or no, what concerns an order is answered by somebody who buys for its branch.
  const about = row.orderId
    ? await ctx.tx
        .selectFrom('purchasing.order')
        .select('branchId')
        .where('id', '=', row.orderId)
        .executeTakeFirst()
    : undefined
  const there = about ? ctx.inBranch(about.branchId) : ctx
  there.require('purchasing.order')
  let draftId: string | null = null
  if (answer.accept) {
    if (row.kind === 'prices') {
      ctx.require('purchasing.suppliers')
      for (const p of row.lines as unknown as z.output<typeof PortalPricesInput>['lines']) {
        await insertPrice(ctx, row.supplierId, p)
      }
    } else if (row.kind === 'change') {
      await applyChange(there, row.orderId ?? '', row.expectedOn, row.lines as unknown as Change[])
    } else if (row.kind === 'bill' && row.fileId) {
      ctx.require('purchasing.bills')
      const order = row.orderId
        ? await ordersOf(ctx, row.supplierId).where('id', '=', row.orderId).executeTakeFirst()
        : undefined
      const branchId = order?.branchId ?? ctx.branch
      const file = await ctx.tx
        .selectFrom('platform.file')
        .select('mime')
        .where('id', '=', row.fileId)
        .executeTakeFirstOrThrow()
      // Without a reader for photos, the person opens the file and types the bill.
      if (await canRead(ctx, file.mime)) {
        draftId = (await startReading(ctx.inBranch(branchId), row.fileId)).id
      }
    }
  }
  await ctx.tx
    .updateTable('purchasing.supplierSubmission')
    .set({
      status: answer.accept ? 'accepted' : 'declined',
      reason: answer.accept ? null : (answer.reason ?? null),
      answeredByName: ctx.actor.name,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('purchasing.supplier_answered', {
    entity: 'supplier',
    entityId: row.supplierId,
    details: { kind: row.kind, accept: answer.accept },
  })
  await ctx.live('purchasing', { branchId: null })
  return { draftId }
}

interface Change {
  orderLineId: string
  packs: number
}

async function applyChange(ctx: Ctx, orderId: string, expectedOn: string | null, changes: readonly Change[]) {
  const order = await ctx.tx
    .selectFrom('purchasing.order')
    .select(['id', 'status', 'totalFils'])
    .where('id', '=', orderId)
    .forUpdate()
    .executeTakeFirst()
  if (!order) throw notFound('Order')
  if (!['approved', 'sent'].includes(order.status)) {
    throw conflict('order_state', 'This order is not waiting for a delivery')
  }
  for (const change of changes) {
    await ctx.tx
      .updateTable('purchasing.orderLine')
      .set({ packs: change.packs })
      .where('id', '=', change.orderLineId)
      .where('orderId', '=', orderId)
      .execute()
  }
  const lines = await ctx.tx
    .selectFrom('purchasing.orderLine')
    .select(['priceFils', 'packs'])
    .where('orderId', '=', orderId)
    .execute()
  const totalFils = lines.reduce((s, l) => s + priceOfPacks(l.priceFils, l.packs), 0)
  // More than was agreed needs somebody who may approve it, where the company asks for that.
  const { approvalAboveFils } = await buyingSettings(ctx)
  if (approvalAboveFils !== null && totalFils > approvalAboveFils && totalFils > order.totalFils) {
    ctx.require('purchasing.approve_order')
  }
  await ctx.tx
    .updateTable('purchasing.order')
    .set({ totalFils, ...(expectedOn && expectedOn >= localDate(ctx.now) ? { expectedOn } : {}) })
    .where('id', '=', orderId)
    .execute()
}
