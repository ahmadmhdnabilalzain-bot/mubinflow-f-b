import type { ChangeNoteInput, ChangeReview } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { itemIndex, priceHistory } from '../../catalog/index.ts'
import { listBranches } from '../../identity/index.ts'
import { listStaff } from '../../people/index.ts'
import { judgedOn, movement, type Series, verdictOf, WINDOW_DAYS, windows } from '../domain/change.ts'
import { branchesFor } from './access.ts'
import { type DaySales, type DishDay, dailyDishes, dailySales } from './daily.ts'
import { tradingDay } from './signals.ts'

/** How far back changes are listed, and how many at most. */
const HISTORY_DAYS = 180
const MOST = 40
/** More prices than this changed in one day are one change to the menu, not one for each dish. */
const ONE_BY_ONE = 5

type Change = Omit<ChangeReview, 'result' | 'judgedOn'>

const change = (found: Partial<Change> & Pick<Change, 'id' | 'day' | 'kind' | 'name'>): Change => ({
  nameAr: null,
  branchId: null,
  fromFils: null,
  toFils: null,
  count: 1,
  noteId: null,
  ...found,
})

/** Prices as the menu's own history remembers them. Offers and timed prices come and go, and are not judged. */
async function priceChanges(ctx: Ctx, since: string): Promise<(Change & { itemId: string | null })[]> {
  const names = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const byDay = new Map<string, { old: number; new: number; itemId: string; branchId: string | null }>()
  for (const p of (await priceHistory(ctx)).reverse()) {
    const day = localDate(new Date(p.at))
    const branchId = p.where?.branchId ?? null
    const special =
      p.where && (p.where.timed || p.where.offer || p.where.channels?.length || p.where.surcharge)
    if (day < since || p.optionName || p.oldFils === null || p.source === 'offer' || special) continue
    const key = `${day} ${branchId ?? ''} ${p.itemId}`
    const seen = byDay.get(key)
    byDay.set(key, { old: seen?.old ?? p.oldFils, new: p.newFils, itemId: p.itemId, branchId })
  }
  const perDay = Map.groupBy(
    [...byDay].filter(([, v]) => v.old !== v.new),
    ([key, v]) => `${key.slice(0, 10)} ${v.branchId ?? ''}`,
  )
  return [...perDay.values()].flatMap<Change & { itemId: string | null }>((found) => {
    const [key, first] = found[0] as [string, { branchId: string | null }]
    const day = key.slice(0, 10)
    if (found.length > ONE_BY_ONE) {
      return [
        {
          ...change({
            id: `prices:${day}:${first.branchId ?? ''}`,
            day,
            kind: 'prices',
            name: '',
            branchId: first.branchId,
            count: found.length,
          }),
          itemId: null,
        },
      ]
    }
    return found.map(([k, v]) => ({
      ...change({
        id: `price:${k}`,
        day,
        kind: 'price',
        name: names.get(v.itemId)?.name ?? '',
        nameAr: names.get(v.itemId)?.nameAr ?? null,
        branchId: v.branchId,
        fromFils: v.old,
        toFils: v.new,
      }),
      itemId: v.itemId,
    }))
  })
}

/** Who joined and who left, for whoever may see the staff list. */
async function staffChanges(ctx: Ctx, since: string, today: string): Promise<Change[]> {
  if (!ctx.can('people.view_staff')) return []
  return (await listStaff(ctx)).flatMap((s) => {
    const of = (kind: 'joined' | 'left', day: string | null) =>
      day && day >= since && day <= today
        ? [
            change({
              id: `${kind}:${s.id}`,
              day,
              kind,
              name: s.name,
              nameAr: s.nameAr ?? null,
              branchId: s.homeBranchId,
            }),
          ]
        : []
    return [...of('joined', s.startDate), ...of('left', s.endDate ?? null)]
  })
}

async function noted(ctx: Ctx, since: string): Promise<Change[]> {
  const rows = await ctx.tx
    .selectFrom('insights.changeNote')
    .selectAll()
    .where('removed', '=', false)
    .where('day', '>=', since)
    .execute()
  return rows.map((r) =>
    change({
      id: `note:${r.id}`,
      noteId: r.id,
      day: r.day,
      kind: r.kind as Change['kind'],
      name: r.title,
      branchId: r.branchId,
    }),
  )
}

export async function changeReviews(ctx: Ctx, branchId?: string): Promise<ChangeReview[]> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const since = addDays(today, -HISTORY_DAYS)
  const ids = new Set(allowed.map((b) => b.id))
  const everyBranch = (await listBranches(ctx)).map((b) => b.id)
  const seeCost = allowed.every((b) => ctx.inBranch(b.id).can('stock.view_cost'))

  const prices = await priceChanges(ctx, since)
  const itemOf = new Map(prices.map((p) => [p.id, p.itemId]))
  const all: Change[] = [
    ...prices.map(({ itemId: _, ...p }) => p),
    ...(await staffChanges(ctx, since, today)),
    ...(await noted(ctx, since)),
  ]
    .filter((c) => !c.branchId || ids.has(c.branchId))
    .sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id))
    .slice(0, MOST)

  const ready = all.filter((c) => judgedOn(c.day) <= today)
  const oldest = [today, ...ready.map((c) => c.day)].sort()[0] as string
  // The rest of the business is looked at in all the branches the person may see, whichever one the change was in.
  const everywhere = await branchesFor(ctx, 'insights.view')
  const scope = { from: addDays(oldest, -WINDOW_DAYS), to: today, branchIds: everywhere.map((b) => b.id) }
  const sales = ready.length ? await dailySales(ctx, scope) : []
  const dishes = ready.length
    ? await dailyDishes(
        ctx,
        scope,
        ready.flatMap((c) => itemOf.get(c.id) ?? []),
      )
    : []

  return all.map((c) => ({
    ...c,
    judgedOn: judgedOn(c.day),
    result:
      judgedOn(c.day) > today
        ? null
        : result(c, {
            itemId: itemOf.get(c.id) ?? null,
            scopeIds: c.branchId ? [c.branchId] : [...ids],
            otherIds: c.branchId ? everyBranch.filter((id) => id !== c.branchId) : [],
            sales,
            dishes,
            seeCost,
            others: all.filter(
              (o) =>
                o.id !== c.id &&
                o.day >= windows(c.day).before.from &&
                o.day <= windows(c.day).after.to &&
                (!o.branchId || !c.branchId || o.branchId === c.branchId),
            ).length,
          }),
  }))
}

interface Figures {
  itemId: string | null
  scopeIds: string[]
  /** The branches the change did not touch. */
  otherIds: string[]
  sales: DaySales[]
  dishes: DishDay[]
  seeCost: boolean
  others: number
}

function result(c: Change, f: Figures): NonNullable<ChangeReview['result']> {
  const { before, after } = windows(c.day)
  const inScope = new Set(f.scopeIds)
  const tradedIn = (range: { from: string; to: string }, branches: Set<string>) =>
    [
      ...new Set(
        f.sales
          .filter((s) => branches.has(s.branchId) && s.day >= range.from && s.day <= range.to)
          .map((s) => s.day),
      ),
    ].sort()
  const series = (
    rows: { day: string; branchId: string; value: number }[],
    branches: Set<string>,
  ): Series => {
    const byDay = new Map<string, number>()
    for (const r of rows) if (branches.has(r.branchId)) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.value)
    const over = (range: { from: string; to: string }) =>
      tradedIn(range, branches).map((d) => byDay.get(d) ?? 0)
    return { before: over(before), after: over(after) }
  }
  const salesRows = f.sales.map((s) => ({ day: s.day, branchId: s.branchId, value: s.netFils }))

  const own = f.dishes.filter((d) => d.menuItemId === f.itemId)
  // Money left after ingredients, where every sale of the dish has a known cost.
  const money = f.itemId !== null && f.seeCost && !own.some((d) => d.incomplete && inScope.has(d.branchId))
  const measure = f.itemId === null ? 'sales' : money ? 'dish_money' : 'dish_sales'
  const thing =
    f.itemId === null
      ? series(salesRows, inScope)
      : series(
          own.map((d) => ({
            day: d.day,
            branchId: d.branchId,
            value: money ? d.netFils - d.costFils : d.netFils,
          })),
          inScope,
        )

  let against: NonNullable<ChangeReview['result']>['against'] = 'nothing'
  let rest: Series | null = null
  const others = series(salesRows, new Set(f.otherIds))
  if (others.before.length && others.after.length) {
    against = 'other_branches'
    rest = others
  } else if (f.itemId !== null) {
    against = 'other_dishes'
    const dishSales = series(
      own.map((d) => ({ day: d.day, branchId: d.branchId, value: d.netFils })),
      inScope,
    )
    const total = series(salesRows, inScope)
    rest = {
      before: total.before.map((v, i) => v - (dishSales.before[i] ?? 0)),
      after: total.after.map((v, i) => v - (dishSales.after[i] ?? 0)),
    }
  }

  const judged = verdictOf(thing, rest)
  const qty = (range: 'before' | 'after') => {
    if (f.itemId === null) return null
    const s = series(
      own.map((d) => ({ day: d.day, branchId: d.branchId, value: d.qty })),
      inScope,
    )[range]
    return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : 0
  }
  return {
    measure,
    verdict: judged.verdict,
    because: judged.because,
    beforePerDayFils: judged.beforePerDay,
    afterPerDayFils: judged.afterPerDay,
    changeBp: judged.changeBp,
    beforeQty: qty('before'),
    afterQty: qty('after'),
    against,
    againstBp: rest ? Math.round((movement(rest) - 1) * 10_000) : 0,
    others: f.others,
  }
}

const mayChange = (ctx: Ctx, branchId: string | null) =>
  branchId ? ctx.inBranch(branchId).require('insights.plan') : ctx.requireEverywhere('insights.plan')

export async function noteChange(ctx: Ctx, id: string, input: ChangeNoteInput): Promise<void> {
  await mayChange(ctx, input.branchId)
  if (input.branchId && !(await listBranches(ctx)).some((b) => b.id === input.branchId))
    throw notFound('Branch')
  const values = { branchId: input.branchId, kind: input.kind, title: input.title, day: input.day }
  const existing = await ctx.tx
    .selectFrom('insights.changeNote')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  // Somebody of one branch may not rewrite what was noted for all of them.
  if (existing && existing.branchId !== input.branchId) await mayChange(ctx, existing.branchId)
  await ctx.tx
    .insertInto('insights.changeNote')
    .values({ id, companyId: ctx.companyId, byName: ctx.actor.name, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('insights.change_noted', {
    entity: 'changeNote',
    entityId: id,
    details: { title: input.title },
  })
}

export async function removeChange(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('insights.changeNote')
    .select(['branchId', 'title'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Change')
  await mayChange(ctx, row.branchId)
  await ctx.tx.updateTable('insights.changeNote').set({ removed: true }).where('id', '=', id).execute()
  await ctx.audit('insights.change_removed', {
    entity: 'changeNote',
    entityId: id,
    details: { title: row.title },
  })
}
