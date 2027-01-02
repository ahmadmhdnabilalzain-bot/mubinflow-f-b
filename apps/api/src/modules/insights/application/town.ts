import type { TownEvent, TownEventInput, TownImport, TownKind } from '@mubinflow/contracts'
import { TOWN_KINDS } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { daysOf, effectOf, eventDays, ratioOf, sheetDate } from '../domain/town.ts'
import { branchesFor } from './access.ts'
import { holidaysAround, salesHistory } from './forecast.ts'
import { stableId } from './ids.ts'
import { tradingDay } from './signals.ts'
import { townFor } from './town-events.ts'

/** Past events older than this are left off the list. */
const SHOWN_BACK_DAYS = 365

export async function townEvents(ctx: Ctx, branchId?: string): Promise<TownEvent[]> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const branchIds = allowed.map((b) => b.id)
  const all = await townFor(ctx, branchIds)
  const history = await salesHistory(ctx, today, branchIds)
  const holidays = holidaysAround(today)
  const taken = eventDays(all)
  return (
    all
      .filter((e) => e.to >= addDays(today, -SHOWN_BACK_DAYS))
      .map((e) => {
        let effect = effectOf(e, all, history, holidays)
        if (e.to < today) {
          // A past event says what it did itself, not what was expected of it.
          const ratios = daysOf(e).flatMap((d) => ratioOf(d, history, taken, holidays) ?? [])
          effect = ratios.length
            ? {
                liftBp: Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length - 1) * 10_000),
                days: ratios.length,
                from: 'same',
              }
            : null
        }
        return {
          id: e.id,
          kind: e.kind as TownKind,
          title: e.title,
          from: e.from,
          to: e.to,
          branchId: e.branchId,
          effect,
        }
      })
      // Coming first, soonest first; then what is over, latest first.
      .sort((a, b) => {
        const over = Number(a.to < today) - Number(b.to < today)
        return over !== 0 ? over : a.to < today ? b.from.localeCompare(a.from) : a.from.localeCompare(b.from)
      })
  )
}

const mayPlan = (ctx: Ctx, branchId: string | null) =>
  branchId ? ctx.inBranch(branchId).require('insights.plan') : ctx.requireEverywhere('insights.plan')

const MOST_LONG = 120

function checkDays(from: string, to: string) {
  if (to < from) throw invalid('bad_period', 'The period ends before it starts')
  if (to > addDays(from, MOST_LONG)) throw invalid('event_too_long', 'An event lasts four months at most')
}

async function write(ctx: Ctx, id: string | ReturnType<typeof stableId>, input: TownEventInput) {
  const values = {
    branchId: input.branchId,
    kind: input.kind,
    title: input.title,
    fromDay: input.from,
    toDay: input.to,
    removed: false,
  }
  await ctx.tx
    .insertInto('insights.townEvent')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
}

export async function saveTown(ctx: Ctx, id: string, input: TownEventInput): Promise<void> {
  await mayPlan(ctx, input.branchId)
  if (input.branchId && !(await listBranches(ctx)).some((b) => b.id === input.branchId))
    throw notFound('Branch')
  checkDays(input.from, input.to)
  const existing = await ctx.tx
    .selectFrom('insights.townEvent')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (existing && existing.branchId !== input.branchId) await mayPlan(ctx, existing.branchId)
  await write(ctx, id, input)
}

export async function removeTown(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('insights.townEvent')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Event')
  await mayPlan(ctx, row.branchId)
  await ctx.tx.updateTable('insights.townEvent').set({ removed: true }).where('id', '=', id).execute()
}

const KIND_WORDS: Record<string, TownKind> = {
  match: 'match',
  مباراة: 'match',
  concert: 'concert',
  حفلة: 'concert',
  'school holiday': 'school_holiday',
  'إجازة مدرسية': 'school_holiday',
  'long weekend': 'long_weekend',
  'عطلة طويلة': 'long_weekend',
}

/** For the whole company. Bringing the same sheet in again changes the entries instead of doubling them. */
export async function importTown(ctx: Ctx, input: TownImport): Promise<{ saved: number }> {
  await ctx.requireEverywhere('insights.plan')
  let saved = 0
  for (const [i, row] of input.rows.entries()) {
    const title = row.title.trim()
    const from = sheetDate(row.from)
    const to = row.to?.trim() ? sheetDate(row.to) : from
    if (title.length < 2 || !from || !to || to < from || title.length > 80) {
      throw invalid('event_row', 'A row needs a name and dates such as 12/03/2027', { row: i + 2 })
    }
    checkDays(from, to)
    const word = (row.kind ?? '').trim().toLocaleLowerCase()
    const kind = (TOWN_KINDS as readonly string[]).includes(word)
      ? (word as TownKind)
      : (KIND_WORDS[word] ?? 'other')
    await write(ctx, stableId(ctx.companyId, 'town', title.toLocaleLowerCase(), from), {
      title,
      kind,
      from,
      to,
      branchId: null,
    })
    saved += 1
  }
  await ctx.audit('insights.town_imported', { details: { count: saved } })
  return { saved }
}
