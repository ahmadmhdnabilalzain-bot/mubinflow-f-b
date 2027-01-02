/**
 * Office round (E53): one link collects what colleagues want, for one pick-up. Where each pays their own, every choice
 * is an online order like any other, paid first, with the person's name on its bag. Where the host pays, the choices
 * wait and become one order with a name on every line. Nothing reaches the kitchen unpaid, and an order nobody paid
 * lapses by the shop's usual rule.
 */
import type { RoundHost, RoundJoin, RoundLine, RoundPick, RoundStart } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { sameSignature, startOnlinePayment } from '../../payments/index.ts'
import { timeProblem } from '../domain/guest.ts'
import { menuFor } from './guest/menu.ts'
import { shopSettings } from './guest/shop.ts'
import { placeGuestOrder } from './guest-orders.ts'
import { loadState, lockOrder } from './state.ts'
import { orderView } from './view.ts'

const MOST_PEOPLE = 40
/** How long the host has to pay once they press Pay. */
const PAY_MINUTES = 20

async function forGuest<T>(ctx: PublicCtx, branchId: string, work: (c: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx.selectFrom('ordering.shop').select('companyId').where('branchId', '=', branchId).executeTakeFirst(),
  )
  if (!row) throw notFound('Round')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Office round' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

async function openShop(ctx: Ctx) {
  const shop = await shopSettings(ctx)
  if (!shop.enabled || !shop.pickup || !shop.rounds) throw notFound('Round')
  return shop
}

const venue = async (ctx: Ctx) => {
  const branch = await getBranch(ctx, ctx.branch)
  const [brand] = await listBrands(ctx)
  return {
    venueName: brand?.name ?? branch.name,
    venueNameAr: brand?.nameAr ?? null,
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
  }
}

const items = async (ctx: Ctx) => {
  const menu = await menuFor(ctx, 'shop')
  const listed = new Set(menu.sections.flatMap((s) => s.itemIds))
  return menu.items.filter((i) => listed.has(i.id) && !i.askStaff && !i.soldOut && i.comboSteps.length === 0)
}

export function roundOffer(ctx: PublicCtx, branchId: string) {
  return forGuest(ctx, branchId, async (c) => {
    const shop = await openShop(c)
    return { ...(await venue(c)), leadMinutes: shop.leadMinutes }
  })
}

const roundRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('ordering.round')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
type Round = NonNullable<Awaited<ReturnType<typeof roundRow>>>

/** Two links to one round: the host's, which sees everything, and the colleagues'. */
const tokenOf = async (ctx: Ctx, id: string, as: 'host' | 'join') =>
  `${id}.${(await ctx.keyedHash(`ordering.round.${as}:${id}`)).slice(0, 32)}`

async function behind(ctx: Ctx, token: string, as: 'host' | 'join'): Promise<Round> {
  const [id = ''] = token.split('.')
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await roundRow(ctx, id) : undefined
  if (!row || !sameSignature(token, await tokenOf(ctx, row.id, as))) throw notFound('Round')
  return row
}

export function startRound(
  ctx: PublicCtx,
  branchId: string,
  input: z.output<typeof RoundStart>,
): Promise<{ hostToken: string }> {
  return forGuest(ctx, branchId, async (c) => {
    const shop = await openShop(c)
    const phone = normalisePhone(input.phone)
    if (!phone) throw invalid('phone_invalid', 'This is not a phone number')
    await c.lock(`ordering.round:${input.requestId}`)
    const before = await roundRow(c, input.requestId)
    if (before) {
      if (before.hostPhone !== phone) throw notFound('Round')
      return { hostToken: await tokenOf(c, before.id, 'host') }
    }
    const problem = timeProblem(shop, input.pickupAt, c.now)
    if (problem) throw conflict(problem, 'Choose another time')
    const closes = Date.parse(input.closesAt)
    // The kitchen needs its usual time after the last choice is in.
    if (closes <= c.now.getTime() || closes > Date.parse(input.pickupAt) - (shop.leadMinutes - 5) * 60_000) {
      throw conflict('round_closes_late', 'Close the round earlier, so the kitchen has time')
    }
    await c.tx
      .insertInto('ordering.round')
      .values({
        id: input.requestId,
        companyId: c.companyId,
        branchId: c.branch,
        hostName: input.name,
        hostPhone: phone,
        pickupAt: input.pickupAt,
        closesAt: input.closesAt,
        pays: input.pays,
        language: input.language,
        createdAt: c.now.toISOString(),
      })
      .execute()
    return { hostToken: await tokenOf(c, input.requestId, 'host') }
  })
}

const isOpen = (ctx: Ctx, round: Round) => round.orderId === null && round.closesAt > ctx.now.toISOString()

const picksOf = (ctx: Ctx, roundId: string) =>
  ctx.tx.selectFrom('ordering.roundPick').selectAll().where('roundId', '=', roundId).orderBy('at').execute()
type PickRow = Awaited<ReturnType<typeof picksOf>>[number]

/** Where an order stands, as a guest needs to know it. */
async function orderState(ctx: Ctx, orderId: string) {
  const view = await orderView(ctx, orderId)
  const paid = view.status !== 'cancelled' && view.checks.some((c) => c.status === 'paid')
  return {
    state: view.status === 'cancelled' ? ('lapsed' as const) : paid ? ('paid' as const) : ('to_pay' as const),
    totalFils: view.totals.totalFils,
  }
}

async function shown(ctx: Ctx, round: Round, pick: PickRow): Promise<RoundPick> {
  const chosen = pick.lines as unknown as RoundLine[]
  const menu = new Map((await menuFor(ctx, 'shop')).items.map((i) => [i.id, i]))
  const lines = chosen.map((l) => ({
    name: menu.get(l.menuItemId)?.name ?? '',
    nameAr: menu.get(l.menuItemId)?.nameAr ?? null,
    qty: l.qty,
  }))
  const estimate = chosen.reduce((sum, l) => {
    const item = menu.get(l.menuItemId)
    const extras = item?.groups.flatMap((g) => g.options).filter((o) => l.options.includes(o.id)) ?? []
    return sum + l.qty * ((item?.priceFils ?? 0) + extras.reduce((s, o) => s + o.priceFils, 0))
  }, 0)
  const order = pick.orderId ?? (round.pays === 'host' ? round.orderId : null)
  if (!order) {
    return { id: pick.id, name: pick.name, state: 'waiting_for_host', totalFils: estimate, lines }
  }
  const at = await orderState(ctx, order)
  return {
    id: pick.id,
    name: pick.name,
    state: at.state,
    totalFils: pick.orderId ? at.totalFils : estimate,
    lines,
  }
}

const about = async (ctx: Ctx, round: Round) => ({
  ...(await venue(ctx)),
  hostName: round.hostName,
  pickupAt: round.pickupAt,
  closesAt: round.closesAt,
  pays: round.pays as 'each' | 'host',
  open: isOpen(ctx, round),
})

export function roundForHost(ctx: PublicCtx, branchId: string, token: string): Promise<RoundHost> {
  return forGuest(ctx, branchId, async (c) => {
    const round = await behind(c, token, 'host')
    const picks: RoundPick[] = []
    for (const pick of await picksOf(c, round.id)) picks.push(await shown(c, round, pick))
    const order = round.orderId ? await orderState(c, round.orderId) : null
    return {
      ...(await about(c, round)),
      joinUrl: `${c.services.guestUrl()}/round/${c.branch}?join=${await tokenOf(c, round.id, 'join')}`,
      picks,
      totalFils:
        order?.totalFils ?? picks.filter((p) => p.state !== 'lapsed').reduce((s, p) => s + p.totalFils, 0),
      paid: order?.state === 'paid',
    }
  })
}

export function roundForColleague(
  ctx: PublicCtx,
  branchId: string,
  token: string,
  pickId?: string,
): Promise<RoundJoin> {
  return forGuest(ctx, branchId, async (c) => {
    const round = await behind(c, token, 'join')
    // Only the phone that made a choice knows its number.
    const mine = pickId ? (await picksOf(c, round.id)).find((p) => p.id === pickId) : undefined
    return {
      ...(await about(c, round)),
      items: isOpen(c, round)
        ? (await items(c)).map((i) => ({
            id: i.id,
            name: i.name,
            nameAr: i.nameAr,
            priceFils: i.priceFils,
            groups: i.groups,
          }))
        : [],
      mine: mine ? await shown(c, round, mine) : null,
    }
  })
}

const guestLines = (lines: readonly RoundLine[], note?: string) =>
  lines.map((l) => ({
    menuItemId: l.menuItemId,
    qty: l.qty * 1_000,
    options: l.options.map((optionId) => ({ optionId, qty: 1 })),
    ...(note ? { note } : {}),
  }))

/** Opens the payment page for all of an order. */
async function payOrder(ctx: Ctx, orderId: string, returnPath: string, language: 'en' | 'ar') {
  const state = await loadState(ctx, await lockOrder(ctx, orderId))
  const check = state.checks.find((c) => c.openFils > 0 && c.shares.length > 0)
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  return startOnlinePayment(ctx, {
    purpose: 'check',
    checkId: check.row.id,
    reference: orderId,
    amountFils: check.openFils,
    tipFils: 0,
    returnPath,
    language,
  })
}

export function chooseForRound(
  ctx: PublicCtx,
  branchId: string,
  token: string,
  input: { requestId: string; name: string; lines: RoundLine[] },
): Promise<{ payUrl: string | null }> {
  return forGuest(ctx, branchId, async (c) => {
    await openShop(c)
    const round = await behind(c, token, 'join')
    await c.lock(`ordering.round:${round.id}`)
    const back = `/round/${c.branch}?join=${token}&pick=${input.requestId}`
    const language = round.language as 'en' | 'ar'
    const picks = await picksOf(c, round.id)
    const again = picks.find((p) => p.id === input.requestId)
    if (again) {
      return { payUrl: again.orderId ? (await payOrder(c, again.orderId, back, language)).payUrl : null }
    }
    if (!isOpen(c, (await roundRow(c, round.id)) as Round)) {
      throw conflict('round_closed', 'This round has closed')
    }
    if (picks.length >= MOST_PEOPLE) throw conflict('round_full', 'This round is full')
    const offered = new Set((await items(c)).map((i) => i.id))
    if (input.lines.some((l) => !offered.has(l.menuItemId))) {
      throw conflict('not_sold_here', 'This is not sold here')
    }
    const order =
      round.pays === 'each'
        ? await placeGuestOrder(c, {
            channel: 'web',
            lines: guestLines(input.lines),
            customerName: `${input.name} · ${round.hostName}`,
            phone: round.hostPhone,
            dueAt: round.pickupAt,
            payBy: round.closesAt,
            signedAs: input.name,
          })
        : null
    await c.tx
      .insertInto('ordering.roundPick')
      .values({
        id: input.requestId,
        companyId: c.companyId,
        branchId: c.branch,
        roundId: round.id,
        name: input.name,
        lines: json(input.lines),
        orderId: order?.orderId ?? null,
        at: c.now.toISOString(),
      })
      .execute()
    return { payUrl: order ? (await payOrder(c, order.orderId, back, language)).payUrl : null }
  })
}

export function payRound(ctx: PublicCtx, branchId: string, token: string): Promise<{ payUrl: string }> {
  return forGuest(ctx, branchId, async (c) => {
    await openShop(c)
    const round = await behind(c, token, 'host')
    await c.lock(`ordering.round:${round.id}`)
    const now = (await roundRow(c, round.id)) as Round
    if (now.pays !== 'host') throw conflict('round_each_pays', 'Everybody pays their own in this round')
    const back = `/round/${c.branch}?host=${token}`
    const language = now.language as 'en' | 'ar'
    if (now.orderId) return { payUrl: (await payOrder(c, now.orderId, back, language)).payUrl }
    // Closed or not: what is in can be paid as long as the kitchen still has its time.
    const shop = await shopSettings(c)
    const problem = timeProblem(shop, now.pickupAt, c.now)
    if (problem) throw conflict(problem, 'It is too late for this round')
    const picks = await picksOf(c, now.id)
    if (picks.length === 0) throw conflict('nothing_to_pay', 'There is nothing to pay')
    const order = await placeGuestOrder(c, {
      channel: 'web',
      // The person's name on every line is what goes on the bags.
      lines: picks.flatMap((p) => guestLines(p.lines as unknown as RoundLine[], p.name)),
      customerName: `${now.hostName} · ${picks.length}`,
      phone: now.hostPhone,
      dueAt: now.pickupAt,
      payBy: new Date(c.now.getTime() + PAY_MINUTES * 60_000).toISOString(),
    })
    await c.tx
      .updateTable('ordering.round')
      .set({ orderId: order.orderId })
      .where('id', '=', now.id)
      .execute()
    return { payUrl: (await payOrder(c, order.orderId, back, language)).payUrl }
  })
}
