import type { PriceTrial, PriceTrialInput } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { archivePriceRule, itemIndex, savePriceRule } from '../../catalog/index.ts'
import { listBranches } from '../../identity/index.ts'
import { movement, verdictOf, WINDOW_DAYS } from '../domain/change.ts'
import { branchesFor } from './access.ts'
import { type DaySales, type DishDay, dailyDishes, dailySales } from './daily.ts'
import { tradingDay } from './signals.ts'

const TRIAL_DAYS = 14
/** Under this many portions in the two weeks, a few guests decide the figure. */
const LEAST_PORTIONS = 20
const RULE_NAME = { name: 'Price trial', nameAr: 'تجربة سعر' }

const ruleFor = (
  input: { itemId: string; branchId: string; priceFils: number },
  schedule: { startsOn: string; endsOn: string | null },
) => ({
  ...RULE_NAME,
  itemIds: [input.itemId],
  sectionIds: [],
  excludeItemIds: [],
  itemTypes: [],
  branchIds: [input.branchId],
  channels: [],
  areaIds: null,
  guestTags: [],
  schedule: { days: [], ...schedule },
  kind: 'fixed' as const,
  value: input.priceFils,
  // Over a plain price of the branch, under a happy hour and the like.
  priority: 1,
})

export async function startTrial(ctx: Ctx, id: string, input: PriceTrialInput): Promise<void> {
  await ctx.lock(`insights.trial:${input.branchId}:${input.itemId}`)
  const branch = (await listBranches(ctx)).find((b) => b.id === input.branchId)
  if (!branch) throw notFound('Branch')
  const item = (await itemIndex(ctx)).find((i) => i.id === input.itemId && i.status === 'active')
  if (!item) throw notFound('Dish')
  if (item.soldBy !== 'portion')
    throw invalid('trial_by_portion', 'Only a dish sold by the portion can be tried')
  if (input.priceFils === item.priceFils) throw invalid('trial_same_price', 'Try a price that is different')
  const startsOn = addDays(await tradingDay(ctx, branch.id), 1)
  const endsOn = addDays(startsOn, TRIAL_DAYS - 1)
  const busy = await ctx.tx
    .selectFrom('insights.priceTrial')
    .select('id')
    .where('branchId', '=', branch.id)
    .where('itemId', '=', input.itemId)
    .where('id', '<>', id)
    .where('stoppedOn', 'is', null)
    .where('endsOn', '>=', addDays(startsOn, -1))
    .executeTakeFirst()
  if (busy) throw conflict('trial_running', 'This dish is already being tried in this branch')
  const ruleId = id
  const inserted = await ctx.tx
    .insertInto('insights.priceTrial')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: branch.id,
      itemId: input.itemId,
      oldFils: item.priceFils,
      newFils: input.priceFils,
      startsOn,
      endsOn,
      ruleId,
      byName: ctx.actor.name,
    })
    // A second sending of the same request changes nothing.
    .onConflict((c) => c.column('id').doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!inserted) return
  await savePriceRule(ctx, ruleId, ruleFor(input, { startsOn, endsOn }))
  await ctx.audit('insights.price_trial_started', {
    entity: 'item',
    entityId: input.itemId,
    details: { name: item.name, fromFils: item.priceFils, toFils: input.priceFils },
  })
}

async function trialRow(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('insights.priceTrial')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Price trial')
  return row
}

export async function stopTrial(ctx: Ctx, id: string): Promise<void> {
  const row = await trialRow(ctx, id)
  if (row.stoppedOn || row.kept) return
  const today = await tradingDay(ctx, row.branchId)
  if (row.endsOn < today) throw conflict('trial_over', 'This trial is already over')
  await archivePriceRule(ctx, row.ruleId)
  await ctx.tx.updateTable('insights.priceTrial').set({ stoppedOn: today }).where('id', '=', id).execute()
}

export async function keepTrial(ctx: Ctx, id: string): Promise<void> {
  const row = await trialRow(ctx, id)
  if (row.kept) return
  if (row.stoppedOn) throw conflict('trial_stopped', 'A stopped trial has no price to keep')
  await savePriceRule(
    ctx,
    row.ruleId,
    ruleFor(
      { itemId: row.itemId, branchId: row.branchId, priceFils: row.newFils },
      { startsOn: row.startsOn, endsOn: null },
    ),
  )
  await ctx.tx.updateTable('insights.priceTrial').set({ kept: true }).where('id', '=', id).execute()
  await ctx.audit('insights.price_trial_kept', { entity: 'item', entityId: row.itemId })
}

interface Days {
  from: string
  to: string
}

const between = (range: Days) => (row: { day: string }) => row.day >= range.from && row.day <= range.to

function side(range: Days, sales: DaySales[], dishes: DishDay[], branchId: string, money: boolean) {
  const here = sales.filter((s) => s.branchId === branchId).filter(between(range))
  const days = here.map((s) => s.day).sort()
  const own = new Map(
    dishes
      .filter((d) => d.branchId === branchId)
      .filter(between(range))
      .map((d) => [d.day, d]),
  )
  const values = days.map((day) => {
    const d = own.get(day)
    return d ? (money ? d.netFils - d.costFils : d.netFils) : 0
  })
  const qty = [...own.values()].reduce((sum, d) => sum + d.qty, 0)
  const bills = here.reduce((sum, s) => sum + s.bills, 0)
  return {
    values,
    figures: {
      days: days.length,
      qty,
      bills,
      guests: here.reduce((sum, s) => sum + s.guests, 0),
      qtyPer100Bills: bills > 0 ? Math.round((qty * 100) / bills) : 0,
      perDayFils: days.length ? Math.round(values.reduce((a, b) => a + b, 0) / days.length) : 0,
    },
  }
}

export async function priceTrials(ctx: Ctx): Promise<PriceTrial[]> {
  const allowed = await branchesFor(ctx, 'insights.view')
  const rows = await ctx.tx
    .selectFrom('insights.priceTrial')
    .selectAll()
    .where(
      'branchId',
      'in',
      allowed.map((b) => b.id),
    )
    .orderBy('startsOn', 'desc')
    .orderBy('id')
    .limit(30)
    .execute()
  if (rows.length === 0) return []
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const names = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const seeCost = allowed.every((b) => ctx.inBranch(b.id).can('stock.view_cost'))
  const scope = {
    from: addDays(
      rows.reduce((min, r) => [min, r.startsOn].sort()[0] as string, today),
      -WINDOW_DAYS,
    ),
    to: today,
    branchIds: allowed.map((b) => b.id),
  }
  const sales = await dailySales(ctx, scope)
  const dishes = await dailyDishes(
    ctx,
    scope,
    rows.map((r) => r.itemId),
  )
  return rows.map((row) => {
    const before = { from: addDays(row.startsOn, -WINDOW_DAYS), to: addDays(row.startsOn, -1) }
    // The days traded at the tried price: up to yesterday while it runs.
    const last = row.stoppedOn ? addDays(row.stoppedOn, -1) : row.endsOn
    const during = { from: row.startsOn, to: [last, addDays(today, -1)].sort()[0] as string }
    const own = dishes.filter((d) => d.menuItemId === row.itemId)
    const money = seeCost && !own.some((d) => d.branchId === row.branchId && d.incomplete)
    const was = side(before, sales, own, row.branchId, money)
    const now = side(during, sales, own, row.branchId, money)
    const state = row.kept
      ? 'kept'
      : row.stoppedOn
        ? 'stopped'
        : today < row.startsOn
          ? 'waiting'
          : today <= row.endsOn
            ? 'running'
            : 'ended'
    const name = names.get(row.itemId)
    const answer = state === 'ended' || state === 'kept' ? judged() : null
    return {
      id: row.id,
      itemId: row.itemId,
      name: name?.name ?? '',
      nameAr: name?.nameAr ?? null,
      branchId: row.branchId,
      oldFils: row.oldFils,
      newFils: row.newFils,
      startsOn: row.startsOn,
      endsOn: row.endsOn,
      state,
      before: was.figures,
      during: now.figures,
      afterCost: money,
      answer,
    }

    /**
     * Against the same dish in the branches where the price stayed, which have the same season and the same week. With
     * no such branch, against everything else sold in this one.
     */
    function judged(): NonNullable<PriceTrial['answer']> {
      const elsewhere = new Set(
        own
          .filter((d) => d.branchId !== row.branchId && d.day >= row.startsOn && d.day <= row.endsOn)
          .map((d) => d.branchId),
      )
      const others = (range: Days) => {
        const byDay = new Map<string, number>()
        if (elsewhere.size) {
          for (const d of own.filter((o) => elsewhere.has(o.branchId)).filter(between(range)))
            byDay.set(d.day, (byDay.get(d.day) ?? 0) + d.netFils)
        } else {
          for (const s of sales.filter((x) => x.branchId === row.branchId).filter(between(range)))
            byDay.set(
              s.day,
              s.netFils - (own.find((d) => d.branchId === row.branchId && d.day === s.day)?.netFils ?? 0),
            )
        }
        return [...byDay.values()]
      }
      const rest = { before: others(before), after: others(during) }
      const verdict = verdictOf({ before: was.values, after: now.values }, rest)
      const few = now.figures.qty < LEAST_PORTIONS * 1_000
      return {
        verdict: few ? 'unclear' : verdict.verdict,
        because: few ? 'few_sales' : verdict.because,
        changeBp: verdict.changeBp,
        against: elsewhere.size ? 'other_branches' : 'other_dishes',
        againstBp: Math.round((movement(rest) - 1) * 10_000),
      }
    }
  })
}
