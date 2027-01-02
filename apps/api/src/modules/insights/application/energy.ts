/** Energy and water against sales. The bills' money is purchasing's; nothing is booked here. */
import type { EnergyBillInput, EnergyBoard, MeterReadingInput, Utility } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { utilityBills } from '../../purchasing/index.ts'
import { analyseEnergy, type MeterReading, nights } from '../domain/energy.ts'

const READINGS_DAYS = 90
const WAITING_DAYS = 120

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

async function salesByHour(ctx: Ctx, from: string, to: string): Promise<number[]> {
  const rows = await ctx.tx
    .selectFrom('insights.sale')
    .select((eb) => ['hour', eb.fn.sum<string>('netFils').as('net')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .groupBy('hour')
    .execute()
  const byHour = new Map(rows.map((r) => [r.hour, Number(r.net)]))
  return Array.from({ length: 24 }, (_, h) => byHour.get(h) ?? 0)
}

export async function energyBoard(ctx: Ctx): Promise<EnergyBoard> {
  const since = addDays(localDate(ctx.now), -READINGS_DAYS)
  const readings = await ctx.tx
    .selectFrom('insights.meterReading')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('at', '>=', `${since}T00:00:00+04:00`)
    .orderBy('at')
    .execute()
  const view: EnergyBoard = {
    utilities: [],
    waiting: [],
    readings: readings
      .slice(-20)
      .reverse()
      .map((r) => ({
        id: r.id,
        utility: r.utility as Utility,
        at: r.at,
        valueMilli: Number(r.valueMilli),
        moment: r.moment as 'closing' | 'opening',
        byName: r.byName,
      })),
  }
  // Whoever reads the meter at night sees the readings and no money.
  if (!ctx.can('insights.view')) return view

  const bills = await ctx.tx
    .selectFrom('insights.energyBill')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('periodTo', 'desc')
    .execute()
  const newest = new Map<string, (typeof bills)[number]>()
  for (const bill of bills) if (!newest.has(bill.utility)) newest.set(bill.utility, bill)
  for (const bill of newest.values()) {
    const own: MeterReading[] = readings
      .filter((r) => r.utility === bill.utility)
      .map((r) => ({
        at: r.at,
        valueMilli: Number(r.valueMilli),
        moment: r.moment as MeterReading['moment'],
      }))
    const read = nights(own)
    view.utilities.push({
      utility: bill.utility as Utility,
      from: bill.periodFrom,
      to: bill.periodTo,
      costFils: Number(bill.costFils),
      unitsMilli: Number(bill.unitsMilli),
      nights: read.length,
      ...analyseEnergy({
        costFils: Number(bill.costFils),
        unitsMilli: Number(bill.unitsMilli),
        days: daysBetween(bill.periodFrom, bill.periodTo),
        salesByHour: await salesByHour(ctx, bill.periodFrom, bill.periodTo),
        nights: read,
      }),
    })
  }
  const taken = new Set(bills.map((b) => b.purchasingBillId))
  view.waiting = (await utilityBills(ctx, addDays(localDate(ctx.now), -WAITING_DAYS))).filter(
    (b) => !taken.has(b.purchasingBillId),
  )
  return view
}

export async function saveEnergyBill(ctx: Ctx, id: string, input: z.output<typeof EnergyBillInput>) {
  await ctx.lock(`insights.energy:${ctx.branch}`)
  if (input.purchasingBillId) {
    const used = await ctx.tx
      .selectFrom('insights.energyBill')
      .select('id')
      .where('purchasingBillId', '=', input.purchasingBillId)
      .where('utility', '=', input.utility)
      .where('id', '<>', id)
      .executeTakeFirst()
    if (used) throw invalid('energy_bill_twice', 'This bill was already read in')
  }
  const values = {
    utility: input.utility,
    periodFrom: input.from,
    periodTo: input.to,
    unitsMilli: input.unitsMilli,
    costFils: input.costFils,
    purchasingBillId: input.purchasingBillId ?? null,
  }
  const saved = await ctx.tx
    .insertInto('insights.energyBill')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) =>
      c.column('id').doUpdateSet(values).where(sql<boolean>`insights.energy_bill.branch_id = ${ctx.branch}`),
    )
    .returning('id')
    .executeTakeFirst()
  if (!saved) throw notFound('Bill')
  await ctx.audit('insights.energy_bill_saved', { entity: 'energyBill', entityId: id, details: values })
  await ctx.live('insights')
  return { ok: true as const }
}

export async function readMeter(ctx: Ctx, id: string, input: z.output<typeof MeterReadingInput>) {
  await ctx.tx
    .insertInto('insights.meterReading')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      utility: input.utility,
      at: ctx.now.toISOString(),
      valueMilli: input.valueMilli,
      moment: input.moment,
      byName: ctx.actor.name,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('insights')
  return { ok: true as const }
}
