import type { BodyOf, GuestSurplus, SurplusBoard, surplusApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { takesOnline } from '../../payments/index.ts'
import { aheadOrder, payAheadOrder } from './ahead.ts'
import { menuFor } from './guest/menu.ts'
import { placeGuestOrder } from './guest-orders.ts'

const SETTING = 'ordering.surplus'
const Setting = z.object({ on: z.boolean() })
const MINUTE = 60_000
/** How long a guest has to pay before the portions go back. */
const PAY_MINUTES = 10
/** Unpaid orders one phone may hold at once, so that nobody empties the offer without paying. */
const OPEN_PER_PHONE = 2

const isOn = async (ctx: Ctx) => (await ctx.setting(SETTING, Setting, { on: false })).on
const urlOf = (ctx: Ctx) => `${ctx.services.guestUrl()}/leftovers/${ctx.branch}`

/** Food and soft drinks that need no choice: never alcohol, shisha or anything with an age to it. */
async function offerable(ctx: Ctx) {
  const menu = await menuFor(ctx, 'shop')
  const usable = menu.items.filter(
    (i) =>
      // Not sold by weight, and served at this hour.
      !i.askStaff &&
      // A leftover price is a discount, which this dish takes none of.
      !i.noDiscounts &&
      !i.containsAlcohol &&
      i.type !== 'alcohol' &&
      i.type !== 'shisha' &&
      !i.needsId &&
      i.comboSteps.length === 0 &&
      // A choice that must be made is made by its usual answer: nobody is asked at closing time.
      i.groups.every(
        (g) => g.min === 0 || g.options.filter((o) => o.isDefault && !o.soldOut).length >= g.min,
      ),
  )
  return usable.map((i) => {
    const usual = i.groups.filter((g) => g.min > 0).flatMap((g) => g.options.filter((o) => o.isDefault))
    return {
      ...i,
      usual: usual.map((o) => ({ optionId: o.id, qty: 1 })),
      priceFils: usual.reduce((sum, o) => sum + o.priceFils, i.priceFils),
      allergens: [...new Set([...i.allergens, ...usual.flatMap((o) => o.addsAllergens)])],
    }
  })
}

/** Portions spoken for, by offer. An order given up frees its portions. */
async function takenBy(ctx: Ctx, ids: readonly string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('ordering.surplusOrder as s')
    .innerJoin('ordering.guestOrder as o', 'o.id', 's.orderId')
    .select(['s.surplusId', 's.qty'])
    .where('s.surplusId', 'in', ids)
    .where('o.status', '!=', 'cancelled')
    .execute()
  const taken = new Map<string, number>()
  for (const row of rows) taken.set(row.surplusId, (taken.get(row.surplusId) ?? 0) + row.qty)
  return taken
}

const rowsSince = (ctx: Ctx, from: Date) =>
  ctx.tx
    .selectFrom('ordering.surplus')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('collectUntil', '>', from.toISOString())
    .orderBy('collectUntil')
    .orderBy('id')
    .execute()

export async function surplusBoard(ctx: Ctx): Promise<SurplusBoard> {
  const items = await offerable(ctx)
  // A day back, so that what was sold last night can still be seen.
  const rows = await rowsSince(ctx, new Date(ctx.now.getTime() - 24 * 60 * MINUTE))
  const taken = await takenBy(
    ctx,
    rows.map((r) => r.id),
  )
  const byId = new Map(items.map((i) => [i.id, i]))
  return {
    on: await isOn(ctx),
    url: urlOf(ctx),
    offers: rows.map((r) => {
      const item = byId.get(r.menuItemId)
      return {
        id: r.id,
        menuItemId: r.menuItemId,
        name: item?.name ?? '—',
        nameAr: item?.nameAr ?? null,
        priceFils: Number(r.priceFils),
        menuPriceFils: item?.priceFils ?? null,
        portions: r.portions,
        taken: taken.get(r.id) ?? 0,
        collectUntil: new Date(r.collectUntil).toISOString(),
        useBy: new Date(r.useBy).toISOString(),
        closedAt: r.closedAt ? new Date(r.closedAt).toISOString() : null,
      }
    }),
    items: items.map(({ id, name, nameAr, priceFils }) => ({ id, name, nameAr, priceFils })),
  }
}

export async function saveSurplusSettings(ctx: Ctx, input: z.output<typeof Setting>) {
  if (input.on && !(await takesOnline(ctx))) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  await ctx.saveSetting(SETTING, input)
  await ctx.audit('ordering.surplus_switched', { details: input })
  return { ok: true as const }
}

export async function addSurplus(ctx: Ctx, input: BodyOf<typeof surplusApi.add>) {
  const item = (await offerable(ctx)).find((i) => i.id === input.menuItemId)
  if (!item) throw invalid('surplus_item', 'This cannot be offered as a leftover')
  if (input.priceFils >= item.priceFils) {
    throw invalid('surplus_price', 'The price must be lower than on the menu')
  }
  const collect = Date.parse(input.collectUntil)
  if (collect <= ctx.now.getTime()) throw invalid('surplus_time', 'Choose a collection time still to come')
  if (collect > Date.parse(input.useBy)) {
    throw invalid('surplus_use_by', 'It must be collected before its use-by time')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('ordering.surplus')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ...input,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('ordering.surplus_offered', {
    entity: 'surplus',
    entityId: id,
    details: { name: item.name, portions: input.portions, priceFils: input.priceFils, useBy: input.useBy },
  })
  await ctx.live('ordering')
  return { ok: true as const }
}

export async function closeSurplus(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('ordering.surplus')
    .set({ closedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Offer')
  await ctx.audit('ordering.surplus_closed', { entity: 'surplus', entityId: id })
  await ctx.live('ordering')
  return { ok: true as const }
}

/** Runs in the branch of the address. A branch that never offered anything has no page. */
async function atBranch<T>(ctx: PublicCtx, branchId: string, work: (inside: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx.selectFrom('ordering.surplus').select('companyId').where('branchId', '=', branchId).executeTakeFirst(),
  )
  if (!row) throw notFound('Leftovers')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Guest' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

/** What can be taken this minute, with what is left of it. */
async function onOffer(ctx: Ctx) {
  const open = (await isOn(ctx)) && (await takesOnline(ctx)) && (await getBranch(ctx)).status === 'active'
  if (!open) return []
  const rows = (await rowsSince(ctx, ctx.now)).filter((r) => !r.closedAt)
  const taken = await takenBy(
    ctx,
    rows.map((r) => r.id),
  )
  const items = new Map((await offerable(ctx)).map((i) => [i.id, i]))
  return rows.flatMap((r) => {
    const item = items.get(r.menuItemId)
    const left = r.portions - (taken.get(r.id) ?? 0)
    if (!item || item.soldOut || left <= 0) return []
    return [{ row: r, item, left }]
  })
}

export function guestSurplus(ctx: PublicCtx, branchId: string): Promise<GuestSurplus> {
  return atBranch(ctx, branchId, async (c) => {
    const company = await getCompany(c)
    const branch = await getBranch(c)
    return {
      venue: `${company.name} · ${branch.name}`,
      venueAr: branch.nameAr ? `${company.name} · ${branch.nameAr}` : null,
      offers: (await onOffer(c)).map(({ row, item, left }) => ({
        id: row.id,
        name: item.name,
        nameAr: item.nameAr,
        priceFils: Number(row.priceFils),
        menuPriceFils: item.priceFils,
        allergens: item.allergens,
        left,
        collectUntil: new Date(row.collectUntil).toISOString(),
      })),
    }
  })
}

export function takeSurplus(ctx: PublicCtx, branchId: string, input: BodyOf<typeof surplusApi.guestOrder>) {
  return atBranch(ctx, branchId, async (c) => {
    // Two phones taking the last portion are answered one after the other.
    await c.lock(`ordering.surplus:${c.branch}`)
    const offers = new Map((await onOffer(c)).map((o) => [o.row.id, o]))
    const wanted = input.lines.map((line) => {
      const offer = offers.get(line.surplusId)
      if (!offer || offer.left < line.qty) {
        throw conflict('surplus_gone', 'Somebody was quicker: not that many are left')
      }
      return { ...line, offer }
    })
    if (new Set(wanted.map((w) => w.offer.row.menuItemId)).size !== wanted.length) {
      throw invalid('surplus_twice', 'Choose each dish once')
    }
    const phone = normalisePhone(input.phone) ?? input.phone
    const { count } = await c.tx
      .selectFrom('ordering.surplusOrder as s')
      .innerJoin('ordering.guestOrder as o', 'o.id', 's.orderId')
      .select((eb) => eb.fn.count<string>('o.id').distinct().as('count'))
      .where('o.branchId', '=', c.branch)
      .where('o.phone', '=', phone)
      .where('o.status', '=', 'open')
      .where('o.payBy', '>', c.now.toISOString())
      .executeTakeFirstOrThrow()
    if (Number(count) >= OPEN_PER_PHONE) {
      throw conflict('surplus_unpaid', 'Pay for what you already chose first')
    }
    const until = Math.min(...wanted.map((w) => new Date(w.offer.row.collectUntil).getTime()))
    const made = await placeGuestOrder(c, {
      channel: 'web',
      customerName: input.name,
      phone,
      lines: wanted.map((w) => ({
        menuItemId: w.offer.row.menuItemId,
        qty: w.qty * 1000,
        options: w.offer.item.usual,
      })),
      fixedPrices: new Map(wanted.map((w) => [w.offer.row.menuItemId, Number(w.offer.row.priceFils)])),
      payBy: new Date(Math.min(c.now.getTime() + PAY_MINUTES * MINUTE, until)).toISOString(),
      note: 'Leftovers, pick-up',
    })
    await c.tx
      .insertInto('ordering.surplusOrder')
      .values(
        wanted.map((w) => ({
          id: c.newId(),
          companyId: c.companyId,
          branchId: c.branch,
          surplusId: w.surplusId,
          orderId: made.orderId,
          qty: w.qty,
        })),
      )
      .execute()
    const returnPath = `/leftovers/${branchId}?order=${made.orderId}`
    const { payUrl } = await payAheadOrder(c, made.orderId, returnPath, input.language)
    return { orderId: made.orderId, payUrl }
  })
}

export function surplusStatus(ctx: PublicCtx, branchId: string, orderId: string) {
  return atBranch(ctx, branchId, async (c) => {
    const taken = await c.tx
      .selectFrom('ordering.surplusOrder as s')
      .innerJoin('ordering.surplus as o', 'o.id', 's.surplusId')
      .select('o.collectUntil')
      .where('s.orderId', '=', orderId)
      .where('s.branchId', '=', c.branch)
      .orderBy('o.collectUntil')
      .executeTakeFirst()
    if (!taken) throw notFound('Order')
    const order = await aheadOrder(c, orderId)
    return {
      state: order.state,
      number: order.number,
      collectUntil: new Date(taken.collectUntil).toISOString(),
    }
  })
}

/** Whether something left over can be taken from this branch now. */
export const leftoversOffered = async (ctx: Ctx): Promise<boolean> => (await onOffer(ctx)).length > 0
