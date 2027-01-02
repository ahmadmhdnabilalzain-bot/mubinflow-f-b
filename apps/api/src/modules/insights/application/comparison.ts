import type { Comparison } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { isDemoCompany, listBranches } from '../../identity/index.ts'
import { COMPARED, type Compared, LEAST_BILLS, LEAST_OTHERS, spread } from '../domain/comparison.ts'
import { within } from './totals.ts'

/** Day of the month from which last month may be worked out, and from which it is shown to anybody. */
const WORKED_OUT_FROM = 3
const SHOWN_FROM = 5

async function agreed(ctx: Ctx): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('insights.comparisonConsent')
    .select('agreed')
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst()
  return row?.agreed ?? false
}

const previousMonth = (day: string) => addDays(`${day.slice(0, 7)}-01`, -1).slice(0, 7)

interface Sums {
  bills: number
  netFils: number
  discountFils: number
  voidFils: number
  lineNetFils: number
  costFils: number
  costedNetFils: number
}

async function sumsOf(ctx: Ctx, month: string, branchId: string): Promise<Sums> {
  const from = `${month}-01`
  const to = addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1)
  const scope = { from, to, branchIds: [branchId] }
  const { rows } = await sql<Record<keyof Sums, string>>`
    with s as (
      select coalesce(count(distinct coalesce(s.order_id, s.invoice_id)) filter (where s.doc = 'invoice' and s.replaces_invoice_id is null), 0) as bills,
             coalesce(sum(s.net_fils), 0) as net, coalesce(sum(s.discount_fils), 0) as discount
        -- All documents: a bill issued again to correct its buyer is cancelled by its own credit note.
        from insights.sale s where ${within(scope, 's')}),
    v as (select coalesce(sum(v.value_fils), 0) as voided from insights.void v where ${within(scope, 'v')}),
    l as (select coalesce(sum(l.net_fils), 0) as net, coalesce(sum(l.cost_fils) filter (where l.costed), 0) as cost,
                 coalesce(sum(l.net_fils) filter (where l.costed), 0) as costed
            from insights.sale_line l where ${within(scope, 'l')})
    select s.bills as "bills", s.net as "netFils", s.discount as "discountFils", v.voided as "voidFils",
           l.net as "lineNetFils", l.cost as "costFils", l.costed as "costedNetFils"
      from s, v, l`.execute(ctx.tx)
  const row = rows[0] as Record<string, string>
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)])) as unknown as Sums
}

const share = (part: number, whole: number) => (whole > 0 ? Math.round((part * 10_000) / whole) : 0)

/**
 * Writes this company's figures of last month, once. Runs daily in the cloud and does its work a few days into the
 * month, when late bills from venues have arrived.
 */
export async function workOutComparison(ctx: Ctx): Promise<void> {
  const day = localDate(ctx.now)
  if (Number(day.slice(8)) < WORKED_OUT_FROM || Number(day.slice(8)) >= SHOWN_FROM) return
  if (!(await agreed(ctx)) || (await isDemoCompany(ctx.tx))) return
  const month = previousMonth(day)
  const byType = new Map<string, { emirates: string[]; sums: Sums[] }>()
  for (const branch of await listBranches(ctx)) {
    const type = branch.venueTypes[0]
    if (!type) continue
    const sums = await sumsOf(ctx, month, branch.id)
    if (sums.bills < LEAST_BILLS) continue
    const held = byType.get(type) ?? { emirates: [], sums: [] }
    held.emirates.push(branch.emirate)
    held.sums.push(sums)
    byType.set(type, held)
  }
  for (const [venueType, { emirates, sums }] of byType) {
    const total = (key: keyof Sums) => sums.reduce((s, x) => s + x[key], 0)
    const emirate =
      emirates.sort(
        (a, b) => emirates.filter((e) => e === b).length - emirates.filter((e) => e === a).length,
      )[0] ?? ''
    await ctx.tx
      .insertInto('insights.comparisonFigure')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        month: `${month}-01`,
        venueType,
        emirate,
        avgBillFils: Math.round(total('netFils') / total('bills')),
        // Said only when most of what sold has a recipe cost.
        foodCostBp:
          total('costedNetFils') * 5 >= total('lineNetFils') * 4 && total('costedNetFils') > 0
            ? share(total('costFils'), total('costedNetFils'))
            : null,
        discountBp: share(total('discountFils'), total('netFils') + total('discountFils')),
        cancelledBp: share(total('voidFils'), total('netFils') + total('voidFils')),
      })
      .onConflict((c) => c.columns(['companyId', 'month', 'venueType']).doNothing())
      .execute()
  }
}

type Figures = {
  companyId: string
  venueType: string
  emirate: string
  avgBillFils: number
  foodCostBp: number | null
  discountBp: number
  cancelledBp: number
}

const figureOf: Record<Compared, (f: Figures) => number | null> = {
  avg_bill: (f) => f.avgBillFils,
  food_cost: (f) => f.foodCostBp,
  discounts: (f) => f.discountBp,
  cancelled: (f) => f.cancelledBp,
}

export async function comparison(ctx: Ctx): Promise<Comparison> {
  const base = { month: null, leastOthers: LEAST_OTHERS, groups: [] }
  if (!(await agreed(ctx))) return { ...base, agreed: false }
  const day = localDate(ctx.now)
  // A month is shown once every company has had its days to work it out.
  const newest = previousMonth(Number(day.slice(8)) >= SHOWN_FROM ? day : `${previousMonth(day)}-28`)
  const mine = await ctx.tx
    .selectFrom('insights.comparisonFigure')
    .selectAll()
    .where('month', '<=', `${newest}-01`)
    .orderBy('month', 'desc')
    .orderBy('venueType')
    .execute()
  const latest = mine[0]?.month
  if (!latest) return { ...base, agreed: true }
  const own = mine.filter((m) => m.month === latest)
  // Other companies' rows are read here and nowhere else, and only sums of ten or more leave this function.
  const others: Figures[] = await withSystem(ctx.services.side, (tx) =>
    tx
      .selectFrom('insights.comparisonFigure')
      .select(['companyId', 'venueType', 'emirate', 'avgBillFils', 'foodCostBp', 'discountBp', 'cancelledBp'])
      .where('month', '=', latest)
      .where(
        'venueType',
        'in',
        own.map((o) => o.venueType),
      )
      .where('companyId', '!=', ctx.companyId)
      .execute(),
  )
  const groups = own.map((figure) => {
    const kind = others.filter((o) => o.venueType === figure.venueType)
    const near = kind.filter((o) => o.emirate === figure.emirate)
    const local = near.length >= LEAST_OTHERS
    const group = local ? near : kind
    return {
      venueType: figure.venueType,
      emirate: local ? figure.emirate : null,
      rows: COMPARED.map((metric) => ({
        metric,
        yours: figureOf[metric](figure),
        others: spread(metric, group.map(figureOf[metric])),
      })),
    }
  })
  return { ...base, agreed: true, month: latest.slice(0, 7), groups }
}

export async function agreeToCompare(ctx: Ctx, input: { agreed: boolean }) {
  await ctx.tx
    .insertInto('insights.comparisonConsent')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      agreed: input.agreed,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  // Taking the yes back takes the figures out as well.
  if (!input.agreed) await ctx.tx.deleteFrom('insights.comparisonFigure').execute()
  await ctx.audit(input.agreed ? 'insights.comparison_joined' : 'insights.comparison_left', {})
  await ctx.live('insights')
  return { ok: true as const }
}
