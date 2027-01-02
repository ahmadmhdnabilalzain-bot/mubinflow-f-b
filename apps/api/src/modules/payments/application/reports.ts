import type {
  Currency,
  DayReport,
  MoneyReport,
  PaymentMethod,
  ShiftReport,
  ShiftSummary,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { expectedCash, type ShiftRow, shiftRow, summaryOf } from './shift.ts'

type Scope = { shiftId: string } | { day: string }

/**
 * Sales are told by the day they were made. The drawer is told by its shifts, whenever in them the money moved, so
 * that its lines and what it should hold cover the same money.
 */

interface Taken {
  method: string
  purpose: string
  amountFils: number
  tipFils: number
  staffId: string | null
}

const sum = <T>(list: readonly T[], of: (item: T) => number) => list.reduce((s, x) => s + of(x), 0)

function byMethod(list: Taken[]) {
  const methods = [...new Set(list.map((p) => p.method))].sort()
  return methods.map((method) => {
    const mine = list.filter((p) => p.method === method)
    return {
      method: method as PaymentMethod,
      // A tip added later is no second payment.
      count: mine.filter((p) => p.amountFils > 0).length,
      amountFils: sum(mine, (p) => p.amountFils),
      tipFils: sum(mine, (p) => p.tipFils),
    }
  })
}

/** Counted less expected, foreign notes among them at their value. */
const differenceOf = (shift: ShiftRow) => {
  const { countedCashFils, expectedCashFils } = summaryOf(shift)
  return (countedCashFils ?? 0) - (expectedCashFils ?? 0)
}

/**
 * Several shifts on one drawer pass its money on: what one leaves, the next starts with. Counted once, the drawer
 * started with the first float, and with whatever was put in or taken out between two shifts.
 */
function passedOn(shifts: ShiftRow[]) {
  const before = new Map<string, ShiftRow>()
  let floatFils = 0
  /** Left the drawer when a shift that was followed by another was closed. */
  let droppedFils = 0
  /** What those shifts were over or short, in dirhams. */
  let offFils = 0
  for (const shift of shifts) {
    const last = before.get(shift.drawer)
    // More than was left was put in; less than was left went to the safe without being written down.
    const between = shift.openingFloatFils - (last?.leftFils ?? 0)
    floatFils += Math.max(0, between)
    droppedFils += Math.max(0, -between)
    if (last) {
      droppedFils += (last.countedFils ?? 0) - (last.leftFils ?? 0)
      offFils += (last.countedFils ?? 0) - (last.expectedFils ?? 0)
    }
    before.set(shift.drawer, shift)
  }
  const lasts = new Set([...before.values()].map((s) => s.id))
  return { floatFils, droppedFils, offFils, lasts }
}

async function figures(ctx: Ctx, scope: Scope, shifts: ShiftRow[]): Promise<MoneyReport> {
  const columns = ['method', 'purpose', 'amountFils', 'tipFils', 'staffId'] as const
  let payments = ctx.tx.selectFrom('payments.payment').select(columns).where('branchId', '=', ctx.branch)
  // Of money given back, what was handed over: cash is rounded to the coin.
  const handedBack = [
    'method',
    'purpose',
    sql<number>`amount_fils + rounding_fils`.as('amountFils'),
    'tipFils',
    'staffId',
  ] as const
  let refunds = ctx.tx.selectFrom('payments.refund').select(handedBack).where('branchId', '=', ctx.branch)
  if ('shiftId' in scope) {
    payments = payments.where('shiftId', '=', scope.shiftId)
    refunds = refunds.where('shiftId', '=', scope.shiftId)
  } else {
    payments = payments.where('businessDay', '=', scope.day)
    refunds = refunds.where('businessDay', '=', scope.day)
  }
  const taken: Taken[] = await payments.execute()
  // No shift has this id, so a day with no shifts has an empty drawer.
  const shiftIds = shifts.length ? shifts.map((s) => s.id) : ['00000000-0000-0000-0000-000000000000']
  const inDrawers: Taken[] = await ctx.tx
    .selectFrom('payments.payment')
    .select(columns)
    .where('branchId', '=', ctx.branch)
    .where('shiftId', 'in', shiftIds)
    .where('method', '=', 'cash')
    .execute()
  const outOfDrawers: Taken[] = await ctx.tx
    .selectFrom('payments.refund')
    .select(handedBack)
    .where('branchId', '=', ctx.branch)
    .where('shiftId', 'in', shiftIds)
    .where('method', '=', 'cash')
    .execute()
  let notes = ctx.tx
    .selectFrom('payments.payment')
    .select(['foreignCurrency', 'foreignMinor', 'foreignFils'])
    .where('branchId', '=', ctx.branch)
    .where('foreignCurrency', 'is not', null)
  notes = notes.where('shiftId', 'in', shiftIds)
  const handed = await notes.execute()
  const foreign = [...new Set(handed.map((n) => n.foreignCurrency as Currency))].sort().map((currency) => {
    const mine = handed.filter((n) => n.foreignCurrency === currency)
    return {
      currency,
      minor: sum(mine, (n) => n.foreignMinor ?? 0),
      fils: sum(mine, (n) => n.foreignFils ?? 0),
    }
  })
  const back: Taken[] = await refunds.execute()
  const moved = await ctx.tx
    .selectFrom('payments.cashMovement')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('shiftId', 'in', shiftIds)
    .orderBy('at')
    .execute()
  const names = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))

  const tips = new Map<string | null, number>()
  for (const p of taken) if (p.tipFils) tips.set(p.staffId, (tips.get(p.staffId) ?? 0) + p.tipFils)
  for (const p of back) if (p.tipFils) tips.set(p.staffId, (tips.get(p.staffId) ?? 0) - p.tipFils)

  const moveOf = (...kinds: string[]) =>
    sum(
      moved.filter((m) => kinds.includes(m.kind)),
      (m) => Math.abs(m.amountFils),
    )
  const chain = passedOn(shifts)
  // What the drawers should hold now: by the last shift of each, less what the ones before were over or short.
  let expectedFils = -chain.offFils
  let stillOpenFils = 0
  for (const shift of shifts.filter((s) => chain.lasts.has(s.id))) {
    if (shift.status === 'closed') expectedFils += shift.expectedFils ?? 0
    else {
      const held = await expectedCash(ctx, shift)
      expectedFils += held
      stillOpenFils += held
    }
  }
  const closed = shifts.filter((s) => s.status === 'closed')
  const allCounted = closed.length > 0 && closed.length === shifts.length

  return {
    businessDay: 'day' in scope ? scope.day : (shifts[0]?.businessDay as string),
    taken: byMethod(taken),
    givenBack: byMethod(back),
    tips: [...tips]
      .filter(([, tipFils]) => tipFils !== 0)
      .map(([staffId, tipFils]) => ({
        staffId,
        name: staffId ? (names.get(staffId) ?? null) : null,
        tipFils,
      })),
    advancesFils: sum(
      taken.filter((p) => p.purpose !== 'check'),
      (p) => p.amountFils,
    ),
    cash: {
      floatFils: chain.floatFils,
      salesFils: sum(
        inDrawers.filter((p) => p.purpose === 'check'),
        (p) => p.amountFils,
      ),
      aheadFils: sum(
        inDrawers.filter((p) => p.purpose !== 'check'),
        (p) => p.amountFils,
      ),
      tipsFils: sum(inDrawers, (p) => p.tipFils),
      refundsFils: sum(outOfDrawers, (p) => p.amountFils + p.tipFils),
      payInFils: moveOf('pay_in'),
      payOutFils: moveOf('pay_out', 'bank_deposit'),
      // The drop at the close of a shift is no movement until another shift follows it.
      droppedFils: moveOf('safe_drop') + chain.droppedFils,
      // Apart from that: it left after the count, so it is no part of what the drawer should have held.
      closingDropFils: sum(
        closed.filter((s) => chain.lasts.has(s.id)),
        (s) => (s.countedFils ?? 0) - (s.leftFils ?? 0),
      ),
      foreignFils: sum(foreign, (f) => f.fils),
      foreign,
      expectedFils,
      stillOpenFils,
      // Only once every drawer is counted: some of them against all would look like money missing.
      countedFils: allCounted
        ? sum(
            closed.filter((s) => chain.lasts.has(s.id)),
            (s) => s.countedFils ?? 0,
          )
        : null,
      differenceFils: allCounted ? sum(closed, (s) => differenceOf(s)) : null,
    },
    differences: closed.flatMap((s) => {
      const differenceFils = differenceOf(s)
      return differenceFils
        ? [{ drawer: s.drawer, name: s.userName, differenceFils, reason: s.differenceReason }]
        : []
    }),
    noSales: moved.filter((m) => m.kind === 'no_sale').length,
    movements: moved.map((m) => ({
      id: m.id,
      at: m.at,
      kind: m.kind as MoneyReport['movements'][number]['kind'],
      amountFils: m.amountFils,
      // The float is named by its kind, in the reader's language. Older rows carry English words here.
      reason: m.kind === 'float' ? '' : m.reason,
      by: m.staffName,
      approvedBy: m.approvedByName,
    })),
  }
}

export async function shiftReport(ctx: Ctx, id: string): Promise<ShiftReport> {
  const shift = await shiftRow(ctx, id)
  if (!shift) throw notFound('Shift')
  await ctx.audit('payments.report_seen', { entity: 'shift', entityId: id })
  return { ...(await figures(ctx, { shiftId: id }, [shift])), shift: summaryOf(shift) }
}

/** The day's cash that went in, less what came out, through drawers opened on another day. */
async function cashElsewhere(ctx: Ctx, day: string): Promise<number> {
  const { rows } = await sql<{ fils: number }>`
    select (
      coalesce((select sum(p.amount_fils + p.tip_fils) from payments.payment p
        join payments.shift s on s.id = p.shift_id
        where p.branch_id = ${ctx.branch} and p.method = 'cash' and p.business_day = ${day}
          and s.business_day <> ${day}), 0)
      - coalesce((select sum(r.amount_fils + r.tip_fils + r.rounding_fils) from payments.refund r
        join payments.shift s on s.id = r.shift_id
        where r.branch_id = ${ctx.branch} and r.method = 'cash' and r.business_day = ${day}
          and s.business_day <> ${day}), 0)
    )::int as fils
  `.execute(ctx.tx)
  return rows[0]?.fils ?? 0
}

export async function dayReport(ctx: Ctx, day: string): Promise<DayReport> {
  const shifts = await ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .orderBy('openedAt')
    .execute()
  const open = await ctx.tx
    .selectFrom('payments.shift')
    .select(['drawer', 'userName', 'businessDay'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where('businessDay', '<=', day)
    .orderBy('openedAt')
    .execute()
  return {
    ...(await figures(ctx, { day }, shifts)),
    shifts: shifts.map(summaryOf),
    openDrawers: open,
    cashInOtherDaysFils: await cashElsewhere(ctx, day),
  }
}

export async function listShifts(ctx: Ctx, from: string, to: string): Promise<ShiftSummary[]> {
  const rows = await ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .orderBy('openedAt', 'desc')
    .execute()
  return rows.map(summaryOf)
}
