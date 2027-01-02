import { type DaySummary, DaySummary as Schema } from '@mubinflow/contracts'
import { addDays, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { getBranch } from '../../identity/index.ts'
import { profitNowFigures } from '../../ledger/index.ts'
import { dirhams } from '../domain/alerts.ts'
import { stableId } from './ids.ts'
import { tradingDay } from './signals.ts'
import { salesBetween, sellers } from './totals.ts'

/** A server that was off at closing time still writes the day up when it comes back within these hours. */
const LATE_HOURS = 6

/** At closing time: the day that just ended, in a few figures that the screens put into sentences. */
export async function summariseAtClosing(ctx: Ctx): Promise<void> {
  const branch = await getBranch(ctx, ctx.branch)
  const hour = new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000).getUTCHours()
  if ((hour - branch.closingHour + 24) % 24 >= LATE_HOURS) return
  await summarise(ctx, addDays(await tradingDay(ctx, ctx.branch), -1))
}

export async function summarise(ctx: Ctx, day: string): Promise<void> {
  const branchIds = [ctx.branch]
  const sales = await salesBetween(ctx, { from: day, to: day, branchIds })
  const voids = await ctx.tx
    .selectFrom('insights.void')
    .select([(eb) => eb.fn.countAll<string>().as('n'), (eb) => eb.fn.sum<string>('valueFils').as('value')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .executeTakeFirstOrThrow()
  if (sales.orders === 0 && Number(voids.n) === 0) return
  const lastWeek = addDays(day, -7)
  const before = await salesBetween(ctx, { from: lastWeek, to: lastWeek, branchIds })
  const short = await ctx.tx
    .selectFrom('insights.drawerCount')
    .select((eb) =>
      eb.fn
        .sum<string>(sql<number>`greatest(${eb.ref('expectedFils')} - ${eb.ref('countedFils')}, 0)`)
        .as('value'),
    )
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .executeTakeFirstOrThrow()
  const [best] = await sellers(ctx, { from: day, to: day, branchIds }, { worst: false, limit: 1 })
  const profit = (await runsCompanyWork(ctx))
    ? await profitNowFigures(ctx, { from: day, to: day, branchId: ctx.branch })
    : null

  const figures: Omit<DaySummary, 'branchId' | 'businessDay' | 'createdAt'> = {
    salesFils: sales.netFils,
    orders: sales.orders,
    lastWeekFils: before.netFils,
    profitFils: profit?.leftFils ?? null,
    voidsFils: Number(voids.value ?? 0),
    voids: Number(voids.n),
    discountsFils: sales.discountFils,
    refundsFils: sales.refundFils,
    cashShortFils: Number(short.value ?? 0),
    best: best ? { name: best.name, nameAr: best.nameAr } : null,
  }
  const inserted = await ctx.tx
    .insertInto('insights.daySummary')
    .values({
      id: stableId(ctx.companyId, 'summary', ctx.branch, day),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: day,
      madeAt: ctx.now.toISOString(),
      figures: json(figures),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!inserted) return
  await ctx.notify({
    away: summaryText(figures),
    kind: figures.profitFils === null ? 'insights.summary' : 'insights.summary_profit',
    // A summary with profit in it goes only to people who may see the books.
    permission: figures.profitFils === null ? 'insights.view' : 'ledger.view',
    branchId: ctx.branch,
    link: '/reports/summaries',
    dedupeKey: `insights.summary:${ctx.branch}:${day}`,
    params: {
      day,
      branch: (await getBranch(ctx, ctx.branch)).name,
      sales: dirhams(figures.salesFils),
      count: figures.orders,
      profit: figures.profitFils === null ? '' : dirhams(figures.profitFils),
      voids: dirhams(figures.voidsFils),
    },
  })
}

/** The day in sentences, for the email. The figures only, never a guest or a member of staff. */
function summaryText(f: Omit<DaySummary, 'branchId' | 'businessDay' | 'createdAt'>) {
  const en = [
    `Sales AED ${dirhams(f.salesFils)} without VAT and charges, orders: ${f.orders}.`,
    `The same day a week before: AED ${dirhams(f.lastWeekFils)}.`,
    f.profitFils === null ? '' : `Net profit: AED ${dirhams(f.profitFils)}.`,
    f.best ? `Best seller: ${f.best.name}.` : '',
    `Cancelled AED ${dirhams(f.voidsFils)}, discounts AED ${dirhams(f.discountsFils)}, refunds AED ${dirhams(f.refundsFils)}.`,
    f.cashShortFils > 0 ? `Drawers short by AED ${dirhams(f.cashShortFils)}.` : '',
  ]
  const ar = [
    `المبيعات ${dirhams(f.salesFils)} درهم بدون الضريبة والرسوم، عدد الطلبات: ${f.orders}.`,
    `اليوم نفسه قبل أسبوع: ${dirhams(f.lastWeekFils)} درهم.`,
    f.profitFils === null ? '' : `صافي الربح: ${dirhams(f.profitFils)} درهم.`,
    f.best ? `الأكثر مبيعاً: ${f.best.nameAr ?? f.best.name}.` : '',
    `الملغى ${dirhams(f.voidsFils)} درهم، الخصومات ${dirhams(f.discountsFils)} درهم، المسترد ${dirhams(f.refundsFils)} درهم.`,
    f.cashShortFils > 0 ? `العجز في أدراج النقد ${dirhams(f.cashShortFils)} درهم.` : '',
  ]
  return { en: en.filter(Boolean).join('\n'), ar: ar.filter(Boolean).join('\n') }
}

export async function summaries(ctx: Ctx, branchIds: string[]): Promise<DaySummary[]> {
  if (branchIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('insights.daySummary')
    .selectAll()
    .where('branchId', 'in', branchIds)
    .orderBy('businessDay', 'desc')
    .orderBy('branchId')
    .limit(60)
    .execute()
  return rows.map((r) =>
    Schema.parse({
      ...(r.figures as object),
      ...(ctx.inBranch(r.branchId).can('ledger.view') ? {} : { profitFils: null }),
      branchId: r.branchId,
      businessDay: r.businessDay,
      createdAt: r.madeAt,
    }),
  )
}
