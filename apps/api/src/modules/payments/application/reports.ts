import type {
  Currency,
  DayReport,
  MoneyReport,
  PaymentMethod,
  ShiftReport,
  ShiftSummary,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { listNames } from '../../identity/index.ts'
import { expectedCash, type ShiftRow, shiftRow, summaryOf } from './shift.ts'

type Scope = { shiftId: string } | { day: string }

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
      count: mine.length,
      amountFils: sum(mine, (p) => p.amountFils),
      tipFils: sum(mine, (p) => p.tipFils),
    }
  })
}

async function figures(ctx: Ctx, scope: Scope, shifts: ShiftRow[]): Promise<MoneyReport> {
  const columns = ['method', 'purpose', 'amountFils', 'tipFils', 'staffId'] as const
  let payments = ctx.tx.selectFrom('payments.payment').select(columns).where('branchId', '=', ctx.branch)
  let refunds = ctx.tx.selectFrom('payments.refund').select(columns).where('branchId', '=', ctx.branch)
  let movements = ctx.tx.selectFrom('payments.cashMovement').selectAll().where('branchId', '=', ctx.branch)
  if ('shiftId' in scope) {
    payments = payments.where('shiftId', '=', scope.shiftId)
    refunds = refunds.where('shiftId', '=', scope.shiftId)
    movements = movements.where('shiftId', '=', scope.shiftId)
  } else {
    payments = payments.where('businessDay', '=', scope.day)
    refunds = refunds.where('businessDay', '=', scope.day)
    movements = movements.where('businessDay', '=', scope.day)
  }
  const taken: Taken[] = await payments.execute()
  let notes = ctx.tx
    .selectFrom('payments.payment')
    .select(['foreignCurrency', 'foreignMinor', 'foreignFils'])
    .where('branchId', '=', ctx.branch)
    .where('foreignCurrency', 'is not', null)
  notes =
    'shiftId' in scope
      ? notes.where('shiftId', '=', scope.shiftId)
      : notes.where('businessDay', '=', scope.day)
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
  const moved = await movements.orderBy('at').execute()
  const names = new Map((await listNames(ctx)).map((p) => [p.id, p.name]))

  const tips = new Map<string | null, number>()
  for (const p of taken) if (p.tipFils) tips.set(p.staffId, (tips.get(p.staffId) ?? 0) + p.tipFils)
  for (const p of back) if (p.tipFils) tips.set(p.staffId, (tips.get(p.staffId) ?? 0) - p.tipFils)

  const cashIn = taken.filter((p) => p.method === 'cash')
  const moveOf = (...kinds: string[]) =>
    sum(
      moved.filter((m) => kinds.includes(m.kind)),
      (m) => Math.abs(m.amountFils),
    )
  let expectedFils = 0
  for (const shift of shifts) {
    expectedFils += shift.status === 'closed' ? (shift.expectedFils ?? 0) : await expectedCash(ctx, shift)
  }
  const closed = shifts.filter((s) => s.status === 'closed')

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
      floatFils: sum(shifts, (s) => s.openingFloatFils),
      salesFils: sum(cashIn, (p) => p.amountFils),
      tipsFils: sum(cashIn, (p) => p.tipFils),
      refundsFils: sum(
        back.filter((p) => p.method === 'cash'),
        (p) => p.amountFils + p.tipFils,
      ),
      payInFils: moveOf('pay_in'),
      payOutFils: moveOf('pay_out', 'bank_deposit'),
      droppedFils: moveOf('safe_drop'),
      foreignFils: sum(foreign, (f) => f.fils),
      foreign,
      expectedFils,
      countedFils: closed.length ? sum(closed, (s) => s.countedFils ?? 0) : null,
    },
    noSales: moved.filter((m) => m.kind === 'no_sale').length,
    movements: moved.map((m) => ({
      id: m.id,
      at: m.at,
      kind: m.kind as MoneyReport['movements'][number]['kind'],
      amountFils: m.amountFils,
      reason: m.reason,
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

export async function dayReport(ctx: Ctx, day: string): Promise<DayReport> {
  const shifts = await ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day)
    .orderBy('openedAt')
    .execute()
  return { ...(await figures(ctx, { day }, shifts)), shifts: shifts.map(summaryOf) }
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
