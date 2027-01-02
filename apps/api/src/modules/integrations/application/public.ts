/**
 * What each address of the public API does. Everything here is for the one branch of the key. A sandbox key sees the
 * menu as it is, the orders of practice, and made-up records elsewhere; nothing it sends reaches a till or the books.
 */
import type { PublicV1 } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { sellableMenu, setAvailability } from '../../catalog/index.ts'
import { lookupGuests } from '../../guests/index.ts'
import { getBranch } from '../../identity/index.ts'
import { addLines, type ExportedOrder, exportedOrders, openOrder } from '../../ordering/index.ts'
import { paymentsOfDays } from '../../payments/index.ts'
import { stockList } from '../../stock/index.ts'
import { documentsFor } from '../../tax/index.ts'
import { sample } from './sandbox.ts'

export interface Key {
  id: string
  name: string
  scopes: string[]
  sandbox: boolean
  expiresAt: string | null
}

type Out<K extends keyof PublicV1> = z.input<PublicV1[K]['response']>
type Days = z.output<PublicV1['orders']['query']>
type NewOrder = z.output<PublicV1['createOrder']['body']>
type Order = Out<'order'>

const MOST_DAYS = 31

function within(days: Days): Days {
  const length = (Date.parse(days.to) - Date.parse(days.from)) / 86_400_000
  if (length < 0 || length >= MOST_DAYS) {
    throw invalid('days_too_many', 'Ask for at most 31 days, the first one first')
  }
  return days
}

export async function keyInfo(ctx: Ctx, key: Key): Promise<Out<'key'>> {
  const branch = await getBranch(ctx)
  return {
    name: key.name,
    branch: { id: branch.id, name: branch.name, nameAr: branch.nameAr },
    scopes: key.scopes as Out<'key'>['scopes'],
    sandbox: key.sandbox,
    expiresAt: key.expiresAt,
  }
}

const sells = (ctx: Ctx) => sellableMenu(ctx, { channel: 'phone' })

export async function menu(ctx: Ctx): Promise<Out<'menu'>> {
  const found = await sells(ctx)
  return {
    sections: found.menus.flatMap((m) =>
      m.sections.map(({ name, nameAr, itemIds }) => ({ name, nameAr, itemIds })),
    ),
    items: found.items.map((i) => ({
      id: i.id,
      name: i.name,
      nameAr: i.nameAr,
      priceFils: i.priceFils,
      soldOut: i.soldOut,
      allergens: i.allergens,
      containsAlcohol: i.containsAlcohol,
      options: i.groups.map((g) => ({
        id: g.id,
        name: g.name,
        nameAr: g.nameAr,
        min: g.min,
        max: g.max,
        choices: g.options.map((o) => ({
          id: o.id,
          name: o.name,
          nameAr: o.nameAr,
          priceFils: o.priceFils,
        })),
      })),
    })),
  }
}

export async function availability(ctx: Ctx, key: Key, itemId: string, available: boolean) {
  if (!(await sells(ctx)).items.some((i) => i.id === itemId)) throw notFound('Item')
  if (!key.sandbox) {
    await setAvailability(ctx, { itemId, action: available ? 'available' : 'sold_out', for: 'today' })
  }
  return { available }
}

const toOrder = (o: ExportedOrder): Order => o

/** The made-up orders of a sandbox key, as it sent them. */
async function pretended(ctx: Ctx, key: Key, filter: (order: Order) => boolean): Promise<Order[]> {
  const rows = await ctx.tx
    .selectFrom('integrations.apiOrder')
    .select('pretend')
    .where('keyId', '=', key.id)
    .where('pretend', 'is not', null)
    .orderBy('madeAt')
    .limit(500)
    .execute()
  return rows.map((r) => r.pretend as Order).filter(filter)
}

export async function orders(ctx: Ctx, key: Key, query: Days): Promise<Out<'orders'>> {
  const { from, to } = within(query)
  const found = (await exportedOrders(ctx, { from, to }, key.sandbox)).map(toOrder)
  if (!key.sandbox) return { orders: found }
  const own = await pretended(ctx, key, (o) => o.businessDay >= from && o.businessDay <= to)
  return { orders: [...found, ...own] }
}

export async function order(ctx: Ctx, key: Key, id: string): Promise<Order> {
  const [found] = await exportedOrders(ctx, { ids: [id] }, key.sandbox)
  if (found) return toOrder(found)
  const [own] = key.sandbox ? await pretended(ctx, key, (o) => o.id === id) : []
  if (!own) throw notFound('Order')
  return own
}

/** The choices sent for a dish, as the till records them. Each has to belong to that dish. */
function chosen(item: Awaited<ReturnType<typeof sells>>['items'][number], choiceIds: string[]) {
  const offered = new Map(item.groups.flatMap((g) => g.options.map((o) => [o.id, o] as const)))
  return choiceIds.map((optionId) => {
    const option = offered.get(optionId)
    if (!option) throw invalid('choice_unknown', 'A choice does not belong to its dish')
    return option
  })
}

async function pretend(ctx: Ctx, input: NewOrder): Promise<Order> {
  const { items } = await sells(ctx)
  const lines = input.lines.map((line) => {
    const item = items.find((i) => i.id === line.itemId)
    if (!item) throw notFound('Item')
    if (item.soldOut) throw conflict('sold_out', 'This is sold out')
    const extra = chosen(item, line.choiceIds).reduce((sum, o) => sum + o.priceFils, 0)
    return {
      itemId: item.id,
      name: item.name,
      nameAr: item.nameAr,
      qty: line.qty * 1000,
      amountFils: (item.priceFils + extra) * line.qty,
      sent: false,
    }
  })
  return {
    id: ctx.newId(),
    number: 0,
    businessDay: ctx.now.toISOString().slice(0, 10),
    channel: 'phone',
    status: 'open',
    openedAt: ctx.now.toISOString(),
    totalFils: lines.reduce((sum, l) => sum + l.amountFils, 0),
    lines,
  }
}

async function place(ctx: Ctx, key: Key, input: NewOrder): Promise<string> {
  const { items } = await sells(ctx)
  const lines = input.lines.map((line) => {
    const item = items.find((i) => i.id === line.itemId)
    if (!item) throw notFound('Item')
    chosen(item, line.choiceIds)
    return {
      menuItemId: line.itemId,
      qty: line.qty * 1000,
      options: line.choiceIds.map((optionId) => ({ optionId, qty: 1 })),
      note: line.note,
      seat: null,
      course: 0,
      confirmAllergy: false,
    }
  })
  const { order: opened } = await openOrder(ctx, {
    channel: 'phone',
    customerName: input.customerName,
    note: [key.name, input.note].filter(Boolean).join(': '),
  })
  // Not sent: the staff look at it and send it, as with an order written down from a call.
  await addLines(ctx, opened.id, { lines, send: false, holdCourses: [], rush: false, confirmAllergy: false })
  return opened.id
}

export async function createOrder(ctx: Ctx, key: Key, input: NewOrder): Promise<Order> {
  await ctx.lock(`integrations.order:${key.id}:${input.reference}`)
  const before = await ctx.tx
    .selectFrom('integrations.apiOrder')
    .select(['orderId', 'pretend'])
    .where('keyId', '=', key.id)
    .where('reference', '=', input.reference)
    .executeTakeFirst()
  if (before?.pretend) return before.pretend as Order
  if (before?.orderId) return order(ctx, key, before.orderId)
  const made = key.sandbox ? await pretend(ctx, input) : null
  const orderId = made ? null : await place(ctx, key, input)
  await ctx.tx
    .insertInto('integrations.apiOrder')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      keyId: key.id,
      reference: input.reference,
      orderId,
      pretend: made ? json(made) : null,
      madeAt: ctx.now.toISOString(),
    })
    .execute()
  return made ?? order(ctx, key, orderId as string)
}

export async function invoices(ctx: Ctx, key: Key, query: Days): Promise<Out<'invoices'>> {
  const days = within(query)
  if (key.sandbox) return { invoices: sample.invoices(days.from) }
  const found = await documentsFor(ctx, { days })
  const here = (d: { branchId: string }) => d.branchId === ctx.branch
  return {
    invoices: [
      ...found.invoices.filter(here).map((d) => ({ d, type: 'invoice' as const })),
      ...found.creditNotes
        .map((c) => c.note)
        .filter(here)
        .map((d) => ({ d, type: 'credit_note' as const })),
    ].map(({ d, type }) => ({
      id: d.id,
      number: d.number,
      type,
      businessDay: d.businessDay,
      issuedAt: d.issuedAt,
      orderId: d.orderId,
      netFils: d.totals.netFils,
      vatFils: d.totals.vatFils,
      totalFils: d.totals.totalFils,
    })),
  }
}

export async function payments(ctx: Ctx, key: Key, query: Days): Promise<Out<'payments'>> {
  const { from, to } = within(query)
  if (key.sandbox) return { payments: sample.payments(from) }
  return { payments: await paymentsOfDays(ctx, from, to) }
}

export async function stock(ctx: Ctx, key: Key): Promise<Out<'stock'>> {
  if (key.sandbox) return { levels: sample.stock }
  return {
    levels: (await stockList(ctx))
      .filter((r) => r.status === 'active' && r.stocked)
      .map((r) => ({
        id: r.id,
        name: r.name,
        nameAr: r.nameAr,
        unit: r.baseUnit,
        onHandQty: r.onHandQty,
        low: r.low,
      })),
  }
}

export async function guests(ctx: Ctx, key: Key, search: string): Promise<Out<'guests'>> {
  if (key.sandbox) return { guests: sample.guests }
  return {
    guests: (await lookupGuests(ctx, search)).map(({ id, name, regularNumber, vip, visits }) => ({
      id,
      name,
      regularNumber,
      vip,
      visits,
    })),
  }
}
