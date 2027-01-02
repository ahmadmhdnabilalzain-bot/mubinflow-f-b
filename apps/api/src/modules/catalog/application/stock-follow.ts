/**
 * The menu follows the stock. Stock says how many portions can be made; this decides what leaves the menu and comes
 * back, keeps the record of it and tells people. What a person switched by hand is never changed here.
 */

import { CatalogSettings, type EventPayload, type StockFollowRow } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { once } from '../../../platform/remember.ts'
import {
  type Follow,
  isKept,
  isShort,
  offByStock,
  portionsLeft,
  type StockFacts,
} from '../domain/stock-follow.ts'

const AUTO_KEY = 'catalog.auto_sold_out'
const FOLLOW_KEY = 'catalog.stock_follow'
const Rest = CatalogSettings.omit({ autoSoldOut: true })
/** More dishes than this going at once is more likely a wrong figure than an empty kitchen: a person is asked. */
const MANY_AT_ONCE = 5
const NAMED = 5

export const lockAvailability = (ctx: Ctx) => ctx.lock(`catalog.availability:${ctx.branch}`)

export async function followSettings(ctx: Ctx): Promise<CatalogSettings> {
  const autoSoldOut = await ctx.setting(AUTO_KEY, z.boolean(), false)
  const rest = await ctx.setting(FOLLOW_KEY, Rest, Rest.parse({}))
  return { autoSoldOut, ...rest }
}

/** Whether the menu of the current branch follows its stock. */
export const followsStock = (ctx: Ctx): Promise<boolean> => ctx.setting(AUTO_KEY, z.boolean(), false)

export async function saveFollow(ctx: Ctx, input: CatalogSettings) {
  const { autoSoldOut, ...rest } = input
  await ctx.saveSetting(AUTO_KEY, autoSoldOut)
  await ctx.saveSetting(FOLLOW_KEY, rest)
}

const followOf = (s: CatalogSettings): Follow => ({
  enabled: s.autoSoldOut,
  reserve: s.reserve,
  packaging: s.packaging,
})

interface Target {
  itemId: string | null
  optionId: string | null
}
const idOf = (t: Target) => (t.itemId ?? t.optionId) as string

interface State extends Target, StockFacts {
  id: string
  short: { name: string; nameAr: string | null; qty: number; baseUnit: string } | null
  countNeeded: boolean
  at: string
}

const STATE = [
  'id',
  'itemId',
  'optionId',
  'portions',
  'portionsPacked',
  'short',
  'countNeeded',
  'freshAt',
  'asked',
  'agreed',
  'at',
] as const

/** Everything needed to judge the dishes of this branch. */
export async function stockFacts(ctx: Ctx) {
  const settings = await followSettings(ctx)
  const follow = followOf(settings)
  const here = `${ctx.companyId} ${ctx.branch}`
  const states = (await once(ctx.tx, 'catalog.stockState', here, () =>
    ctx.tx.selectFrom('catalog.stockState').select(STATE).where('branchId', '=', ctx.branch).execute(),
  )) as unknown as State[]
  const never = new Set(
    (
      await once(ctx.tx, 'catalog.stockNever', ctx.companyId, () =>
        ctx.tx.selectFrom('catalog.stockNever').select('itemId').execute(),
      )
    ).map((r) => r.itemId),
  )
  const kept = new Map(
    (
      await once(ctx.tx, 'catalog.availability', `kept ${here}`, () =>
        ctx.tx
          .selectFrom('catalog.availability')
          .select(['itemId', 'optionId', 'haveItSince'])
          .where('branchId', '=', ctx.branch)
          .where('haveItSince', 'is not', null)
          .execute(),
      )
    ).map((r) => [idOf(r), r.haveItSince]),
  )
  const byId = new Map(states.map((s) => [idOf(s), s]))
  const off = (id: string) => {
    const state = byId.get(id)
    return state ? offByStock(follow, state, never.has(id), kept.get(id) ?? null) : false
  }
  return { settings, follow, byId, never, kept, off }
}

/**
 * Which dishes and options the stock takes off. A branch whose menu does not follow its stock takes none off, and an
 * order is not the place to read its stock figures.
 */
export async function offNow(ctx: Ctx): Promise<(id: string) => boolean> {
  return (await followsStock(ctx)) ? (await stockFacts(ctx)).off : () => false
}

async function namesOf(ctx: Ctx, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, { name: string; nameAr: string | null }>()
  const items = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'name', 'nameAr'])
    .where('id', 'in', [...ids])
    .execute()
  const options = await ctx.tx
    .selectFrom('catalog.option')
    .select(['id', 'name', 'nameAr'])
    .where('id', 'in', [...ids])
    .execute()
  return new Map([...items, ...options].map((r) => [r.id, r]))
}

const listed = (names: readonly string[]) =>
  names.slice(0, NAMED).join(', ') + (names.length > NAMED ? ` +${names.length - NAMED}` : '')

/** Writes down that something left or came back, and tells the screens and delivery apps. */
export async function announceStock(ctx: Ctx, target: Target, out: boolean, short: State['short']) {
  if (out) {
    await ctx.tx
      .insertInto('catalog.stockOutage')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        itemId: target.itemId,
        optionId: target.optionId,
        wentAt: ctx.now.toISOString(),
        short: short ? json(short) : null,
      })
      .execute()
  } else {
    await ctx.tx
      .updateTable('catalog.stockOutage')
      .set({ cameAt: ctx.now.toISOString() })
      .where('branchId', '=', ctx.branch)
      .where(target.itemId ? 'itemId' : 'optionId', '=', idOf(target))
      .where('cameAt', 'is', null)
      .execute()
  }
  await ctx.emit('catalog.availability_changed', {
    menuItemId: target.itemId,
    optionId: target.optionId,
    soldOut: out,
  })
  await ctx.live('catalog', { id: idOf(target) })
}

type Report = EventPayload<'stock.portions_changed'>['dishes'][number]

/** Takes in what stock says. Only what is newer than what is stored counts, so a late message changes nothing. */
export async function noteStock(ctx: Ctx, dishes: readonly Report[], occurredAt: string): Promise<void> {
  if (!ctx.branchId || dishes.length === 0) return
  await lockAvailability(ctx)
  const before = await stockFacts(ctx)
  const at = new Date(occurredAt).toISOString()
  const fresh = dishes.filter((d) => {
    const old = before.byId.get(d.id)
    return !old || old.at <= at
  })
  if (fresh.length === 0) return
  const factsOf = (d: Report, asked: boolean, agreed: boolean): StockFacts => ({
    portions: d.portions,
    portionsPacked: d.portionsPacked,
    freshAt: d.freshAt,
    asked,
    agreed,
  })
  const newly = fresh.filter((d) => {
    const old = before.byId.get(d.id)
    const short = isShort(before.follow, factsOf(d, false, false))
    return short && !before.never.has(d.id) && !(old && isShort(before.follow, old))
  })
  const askAll = before.settings.askFirst || newly.length > MANY_AT_ONCE
  const asking = new Set<string>()
  for (const dish of fresh) {
    const old = before.byId.get(dish.id)
    const short = isShort(before.follow, factsOf(dish, false, false))
    // A question stays open while it is short; once it is back, the next time is asked again.
    const agreed = short && (old?.agreed ?? false)
    const isNew = newly.includes(dish)
    const asked = short && !agreed && ((old?.asked ?? false) || (isNew && askAll && before.follow.enabled))
    if (asked && isNew) asking.add(dish.id)
    const values = {
      portions: dish.portions,
      portionsPacked: dish.portionsPacked,
      short: dish.short ? json(dish.short) : null,
      countNeeded: dish.countNeeded,
      freshAt: dish.freshAt,
      asked,
      agreed,
      at,
    }
    await ctx.tx
      .insertInto('catalog.stockState')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        itemId: dish.kind === 'item' ? dish.id : null,
        optionId: dish.kind === 'option' ? dish.id : null,
        ...values,
      })
      .onConflict((c) => c.columns(['branchId', 'itemId', 'optionId']).doUpdateSet(values))
      .execute()
  }
  const after = await stockFacts(ctx)
  const gone: string[] = []
  for (const dish of fresh) {
    const was = before.off(dish.id)
    const now = after.off(dish.id)
    if (was === now) continue
    const target = {
      itemId: dish.kind === 'item' ? dish.id : null,
      optionId: dish.kind === 'option' ? dish.id : null,
    }
    await announceStock(ctx, target, now, dish.short)
    if (now) gone.push(dish.id)
  }
  // Already off, or waiting for an answer: the figure shown as the reason may still have changed.
  if (fresh.some((d) => after.off(d.id) || after.byId.get(d.id)?.asked)) await ctx.live('catalog')
  await tell(ctx, gone, [...asking], fresh)
}

async function tell(ctx: Ctx, gone: string[], asking: string[], fresh: readonly Report[]) {
  const names = await namesOf(ctx, [...gone, ...asking])
  for (const [kind, ids] of [
    ['catalog.stock_out', gone],
    ['catalog.stock_ask', asking],
  ] as const) {
    if (ids.length === 0) continue
    await ctx.notify({
      kind,
      severity: 'warning',
      params: {
        names: listed(ids.map((id) => names.get(id)?.name ?? '')),
        namesAr: listed(ids.map((id) => names.get(id)?.nameAr ?? names.get(id)?.name ?? '')),
      },
      link: '/sold-out',
      permission: 'catalog.mark_sold_out',
    })
  }
  if (fresh.some((d) => d.countNeeded)) {
    await ctx.notify({
      kind: 'catalog.stock_count',
      params: {},
      link: '/stock/count',
      permission: 'catalog.mark_sold_out',
      // Said once a day: sloppy figures would otherwise speak at every sale.
      dedupeKey: `catalog.stock_count:${ctx.branch}:${ctx.now.toISOString().slice(0, 10)}`,
    })
  }
}

/**
 * Takes ordered portions off what stock says can be made, so that of two guests ordering the last one only one gets it.
 * Stock's next figure replaces this one.
 */
export async function takeFromStock(ctx: Ctx, wanted: ReadonlyMap<string, number>): Promise<void> {
  const ids = [...wanted.keys()]
  if (ids.length === 0 || !(await followsStock(ctx))) return
  await ctx.tx
    .selectFrom('catalog.stockState')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where((eb) => eb.or([eb('itemId', 'in', ids), eb('optionId', 'in', ids)]))
    .orderBy('id')
    .forUpdate()
    .execute()
  const facts = await stockFacts(ctx)
  for (const [id, milli] of wanted) {
    const state = facts.byId.get(id)
    const take = Math.ceil(milli / 1_000)
    if (!state || take <= 0 || facts.never.has(id) || (state.asked && !state.agreed)) continue
    if (isKept(facts.kept.get(id) ?? null, state.freshAt)) continue
    const left = portionsLeft(facts.follow, state)
    if (left === null) continue
    const sellable = Math.max(0, left - facts.follow.reserve + 1)
    if (take > sellable) {
      const name = (await namesOf(ctx, [id])).get(id)
      throw new AppError(409, 'sold_out', `${name?.name}: sold out`, {
        about: name?.name,
        aboutAr: name?.nameAr,
        left: sellable,
      })
    }
    await moveStockState(ctx, state, -take)
    if (left - take >= facts.follow.reserve) continue
    // This order brought it under the reserve.
    if (facts.settings.askFirst && !state.agreed) {
      await ctx.tx.updateTable('catalog.stockState').set({ asked: true }).where('id', '=', state.id).execute()
      await tell(ctx, [], [id], [])
    } else {
      await announceStock(ctx, state, true, state.short)
      await tell(ctx, [id], [], [])
    }
  }
}

async function moveStockState(ctx: Ctx, state: State, by: number) {
  await ctx.tx
    .updateTable('catalog.stockState')
    .set({
      portions: sql<number>`portions + ${by}::int`,
      portionsPacked: sql<number>`portions_packed + ${by}::int`,
    })
    .where('id', '=', state.id)
    .execute()
}

/** Gives back what a cancelled order took before it was made. */
export async function returnToStock(ctx: Ctx, wanted: ReadonlyMap<string, number>): Promise<void> {
  if (wanted.size === 0 || !(await followsStock(ctx))) return
  const facts = await stockFacts(ctx)
  for (const [id, milli] of wanted) {
    const state = facts.byId.get(id)
    const back = Math.ceil(milli / 1_000)
    if (!state || back <= 0 || portionsLeft(facts.follow, state) === null) continue
    const was = facts.off(id)
    await moveStockState(ctx, state, back)
    if (was && !(await stockFacts(ctx)).off(id)) await announceStock(ctx, state, false, state.short)
  }
}

/** A person agrees that a dish should leave the menu. */
export async function agreeGone(ctx: Ctx, target: Target): Promise<void> {
  await lockAvailability(ctx)
  const before = await stockFacts(ctx)
  const state = before.byId.get(idOf(target))
  if (!state?.asked) return
  await ctx.tx
    .updateTable('catalog.stockState')
    .set({ asked: false, agreed: true })
    .where('id', '=', state.id)
    .execute()
  if ((await stockFacts(ctx)).off(idOf(target))) await announceStock(ctx, state, true, state.short)
  await ctx.audit('catalog.stock_agreed', {
    entity: state.itemId ? 'item' : 'option',
    entityId: idOf(target),
  })
}

/** A person said it is there although stock says not: ask for the count that settles it. */
export async function askForCount(ctx: Ctx, id: string): Promise<void> {
  const facts = await stockFacts(ctx)
  const short = facts.byId.get(id)?.short
  await ctx.notify({
    kind: 'catalog.stock_count',
    params: short ? { name: short.name, nameAr: short.nameAr ?? short.name } : {},
    link: '/stock/count',
    permission: 'catalog.mark_sold_out',
  })
}

/** What stock says about the dishes of this branch, for the sold-out screen. */
export async function stockFollow(ctx: Ctx): Promise<StockFollowRow[]> {
  const facts = await stockFacts(ctx)
  const ids = [...new Set([...facts.byId.keys(), ...facts.never])]
  const names = await namesOf(ctx, ids)
  const since = new Map(
    (
      await ctx.tx
        .selectFrom('catalog.stockOutage')
        .select(['itemId', 'optionId', 'wentAt'])
        .where('branchId', '=', ctx.branch)
        .where('cameAt', 'is', null)
        .execute()
    ).map((r) => [idOf(r), r.wentAt]),
  )
  return ids.flatMap((id) => {
    const name = names.get(id)
    if (!name) return []
    const state = facts.byId.get(id)
    const out = facts.off(id)
    return {
      itemId: state ? state.itemId : id,
      optionId: state?.optionId ?? null,
      name: name.name,
      nameAr: name.nameAr,
      portions: state ? portionsLeft(facts.follow, state) : null,
      out,
      asked: facts.follow.enabled && !!state?.asked && !facts.never.has(id),
      kept: !!state && isShort(facts.follow, state) && isKept(facts.kept.get(id) ?? null, state.freshAt),
      countNeeded: state?.countNeeded ?? false,
      never: facts.never.has(id),
      short: state?.short ?? null,
      since: out ? (since.get(id) ?? null) : null,
    }
  })
}

export async function setNeverFollow(ctx: Ctx, itemId: string, never: boolean) {
  if (never) {
    await ctx.tx
      .insertInto('catalog.stockNever')
      .values({ id: ctx.newId(), companyId: ctx.companyId, itemId })
      .onConflict((c) => c.columns(['companyId', 'itemId']).doNothing())
      .execute()
  } else {
    await ctx.tx.deleteFrom('catalog.stockNever').where('itemId', '=', itemId).execute()
  }
  await ctx.audit(never ? 'catalog.stock_never' : 'catalog.stock_follows', {
    entity: 'item',
    entityId: itemId,
  })
  await ctx.live('catalog', { id: itemId })
  return { ok: true as const }
}
