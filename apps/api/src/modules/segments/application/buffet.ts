import { BuffetRules, type Sitting } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { alcoholicItems, singleDrinksHere } from '../../catalog/index.ts'
import { listTables } from '../../floor/index.ts'
import { placeStaffOrder } from '../../ordering/index.ts'
import { childPrice } from '../domain/counter.ts'
import { BUFFET, requireVenue } from './venue.ts'

const SETTING = 'segments.buffet'
const NOT_SET: BuffetRules = {
  adultItemId: null,
  childItemId: null,
  drinksItemId: null,
  childBy: 'age',
  freeUnder: 4,
  childUpTo: 11,
  minutes: 120,
  warnMinutes: 15,
}

const rulesOf = (ctx: Ctx) => ctx.setting(SETTING, BuffetRules, NOT_SET)

export async function buffetRules(ctx: Ctx) {
  await requireVenue(ctx, BUFFET)
  return rulesOf(ctx)
}

export async function saveBuffetRules(ctx: Ctx, input: BuffetRules) {
  await requireVenue(ctx, BUFFET)
  if (input.childUpTo < input.freeUnder) {
    throw invalid('child_limits', 'The child price ends before free eating does')
  }
  // A drinks package with alcohol in it is "all you can drink", which Abu Dhabi does not allow.
  if (input.drinksItemId && (await singleDrinksHere(ctx))) {
    if ((await alcoholicItems(ctx, [input.drinksItemId])).size > 0) {
      throw invalid('alcohol_offer', 'Free drinks and several drinks for one price are not allowed here')
    }
  }
  await ctx.saveSetting(SETTING, input)
  await ctx.audit('segments.buffet_set', { details: input })
  await ctx.live('segments')
  return { ok: true as const }
}

export async function seatParty(
  ctx: Ctx,
  id: string,
  input: { tableId?: string | null | undefined; adults: number; children: number[]; drinks: number },
) {
  await requireVenue(ctx, BUFFET)
  await ctx.lock(`segments.sitting:${id}`)
  const before = await ctx.tx
    .selectFrom('segments.buffetSitting')
    .select(['orderId', 'checkId'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (before) return before
  const rules = await rulesOf(ctx)
  if (!rules.adultItemId) throw invalid('buffet_not_set', 'Set the buffet prices first')
  const prices = input.children.map((c) => childPrice(c, rules))
  const adults = input.adults + prices.filter((p) => p === 'adult').length
  const children = prices.filter((p) => p === 'child').length
  const free = prices.filter((p) => p === 'free').length
  if (adults + children === 0) throw invalid('nothing_ordered', 'Nothing was chosen')
  if (children && !rules.childItemId) throw invalid('buffet_not_set', 'Set the buffet prices first')
  if (input.drinks && !rules.drinksItemId) throw invalid('buffet_not_set', 'Set the buffet prices first')
  const lines = [
    { menuItemId: rules.adultItemId, qty: adults * 1_000 },
    ...(children ? [{ menuItemId: rules.childItemId as string, qty: children * 1_000 }] : []),
    ...(input.drinks ? [{ menuItemId: rules.drinksItemId as string, qty: input.drinks * 1_000 }] : []),
  ].filter((l) => l.qty > 0)
  const order = await placeStaffOrder(ctx, {
    channel: 'waiter',
    tableIds: input.tableId ? [input.tableId] : [],
    covers: adults + children + free,
    lines,
    send: true,
  })
  const checkId = order.checks[0]?.id
  if (!checkId) throw new Error('The order has no check')
  const names = input.tableId ? ((await listTables(ctx)).find((t) => t.id === input.tableId)?.name ?? '') : ''
  const ends = new Date(ctx.now.getTime() + rules.minutes * 60_000)
  await ctx.tx
    .insertInto('segments.buffetSitting')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.id,
      checkId,
      tables: names,
      adults,
      children,
      freeChildren: free,
      startedAt: ctx.now.toISOString(),
      endsAt: ends.toISOString(),
      warnAt: new Date(ends.getTime() - rules.warnMinutes * 60_000).toISOString(),
    })
    .execute()
  await ctx.audit('segments.buffet_seated', {
    entity: 'order',
    entityId: order.id,
    details: { adults, children, free },
  })
  await ctx.live('segments', { id })
  return { orderId: order.id, checkId }
}

export async function listSittings(ctx: Ctx): Promise<Sitting[]> {
  await requireVenue(ctx, BUFFET)
  const rows = await ctx.tx
    .selectFrom('segments.buffetSitting')
    .select([
      'id',
      'orderId',
      'tables',
      'adults',
      'children',
      'freeChildren',
      'startedAt',
      'endsAt',
      'warnAt',
    ])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .orderBy('endsAt')
    .execute()
  return rows.map(({ warnAt, ...r }) => ({
    ...r,
    minutesLeft: Math.floor((Date.parse(r.endsAt) - ctx.now.getTime()) / 60_000),
    warn: ctx.now.getTime() >= Date.parse(warnAt),
  }))
}

/** Tells the floor once, when a party's time is nearly over. */
export async function warnSittings(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('segments.buffetSitting')
    .select(['id', 'tables'])
    .where('branchId', '=', ctx.branch)
    .where('endedAt', 'is', null)
    .where('warnAt', '<=', ctx.now.toISOString())
    .execute()
  for (const s of due) {
    await ctx.notify({
      kind: 'segments.buffet_time',
      severity: 'warning',
      permission: 'segments.buffet',
      params: { tables: s.tables },
      link: '/buffet',
      dedupeKey: `segments.buffet:${s.id}`,
    })
  }
}

/** The party left, or the order was called off. */
export async function endSitting(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('segments.buffetSitting')
    .set({ endedAt: ctx.now.toISOString() })
    .where('orderId', '=', orderId)
    .where('endedAt', 'is', null)
    .execute()
}
