import type {
  CashMovementKind,
  CloseShiftInput,
  Currency,
  DrawerInput,
  OpenShiftInput,
  ShiftSummary,
} from '@mubinflow/contracts'
import { foreignValueFils } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { openDrawer } from '../../devices/index.ts'
import { colleaguesWho, listNames } from '../../identity/index.ts'
import { allowAmount } from './limits.ts'
import { today } from './money.ts'
import { tillSettings } from './settings.ts'

/** One person opens, closes or takes a drawer of a branch at a time. */
const lockDrawers = (ctx: Ctx) => ctx.lock(`payments.drawers:${ctx.branch}`)

export const shiftRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

export type ShiftRow = NonNullable<Awaited<ReturnType<typeof shiftRow>>>

/** The open shift of the person working, whose drawer takes their cash. */
export const myShift = async (ctx: Ctx): Promise<ShiftRow | undefined> =>
  ctx.actor.kind === 'user'
    ? ctx.tx
        .selectFrom('payments.shift')
        .selectAll()
        .where('branchId', '=', ctx.branch)
        .where('userId', '=', ctx.actor.id)
        .where('status', '=', 'open')
        .executeTakeFirst()
    : undefined

/**
 * The shift whose drawer money is about to go into or out of. The row is held until the transaction ends, so the
 * shift is not closed over it: closing waits and sees the money, or this waits and finds the shift closed.
 */
export async function requireShift(ctx: Ctx): Promise<ShiftRow> {
  const shift =
    ctx.actor.kind === 'user'
      ? await ctx.tx
          .selectFrom('payments.shift')
          .selectAll()
          .where('branchId', '=', ctx.branch)
          .where('userId', '=', ctx.actor.id)
          .where('status', '=', 'open')
          .forShare()
          .executeTakeFirst()
      : undefined
  if (!shift) throw conflict('no_shift', 'Open your shift first')
  return shift
}

export function summaryOf(row: ShiftRow): ShiftSummary {
  const closed = row.status === 'closed'
  return {
    id: row.id,
    number: row.number,
    drawer: row.drawer,
    userId: row.userId,
    userName: row.userName,
    businessDay: row.businessDay,
    openedAt: row.openedAt,
    openingFloatFils: row.openingFloatFils,
    status: closed ? 'closed' : 'open',
    counted: row.countedFils !== null,
    closedAt: row.closedAt,
    closedByName: row.closedByName,
    // With the foreign notes at their value, so that the difference shown is the whole one.
    expectedCashFils: closed ? (row.expectedFils ?? 0) + total(foreignOf(row), 'expectedFils') : null,
    countedCashFils: closed ? (row.countedFils ?? 0) + total(foreignOf(row), 'countedFils') : null,
    differenceReason: row.differenceReason,
  }
}

const lastClosedOn = (ctx: Ctx, drawer: string) =>
  ctx.tx
    .selectFrom('payments.shift')
    .select('leftFils')
    .where('branchId', '=', ctx.branch)
    .where('drawer', '=', drawer)
    .where('status', '=', 'closed')
    .orderBy('closedAt', 'desc')
    .limit(1)
    .executeTakeFirst()

/** What was left in each drawer, and who has it open. */
export async function drawers(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('payments.shift')
    .select(['drawer', 'leftFils', 'userName', 'status'])
    .distinctOn('drawer')
    .where('branchId', '=', ctx.branch)
    .orderBy('drawer')
    .orderBy(sql`status = 'open'`, 'desc')
    .orderBy('closedAt', 'desc')
    .execute()
  return rows.map((r) => ({
    drawer: r.drawer,
    leftFils: r.leftFils ?? 0,
    openBy: r.status === 'open' ? r.userName : null,
  }))
}

async function cashMoved(
  ctx: Ctx,
  shift: ShiftRow,
  kind: Exclude<CashMovementKind, 'no_sale'>,
  movementId: string,
  amountFils: number,
  reason: string,
) {
  await ctx.emit('payments.cash_moved', {
    movementId,
    shiftId: shift.id,
    kind,
    amountFils,
    reason,
    businessDay: await today(ctx),
  })
}

async function writeMovement(
  ctx: Ctx,
  shift: ShiftRow,
  kind: CashMovementKind,
  amountFils: number,
  reason: string,
) {
  const id = ctx.newId()
  const approver = ctx.approvedBy
    ? ((await listNames(ctx)).find((p) => p.id === ctx.approvedBy)?.name ?? null)
    : null
  await ctx.tx
    .insertInto('payments.cashMovement')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      shiftId: shift.id,
      kind,
      amountFils,
      reason,
      staffId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      staffName: ctx.actor.name,
      approvedBy: ctx.approvedBy,
      approvedByName: approver,
      businessDay: await today(ctx),
      at: ctx.now.toISOString(),
    })
    .execute()
  if (kind !== 'no_sale') await cashMoved(ctx, shift, kind, id, amountFils, reason)
  else {
    await ctx.emit('payments.drawer_opened', {
      movementId: id,
      reason,
      byName: ctx.actor.name,
      businessDay: await today(ctx),
    })
  }
}

async function startShift(
  ctx: Ctx,
  person: { id: string; name: string },
  input: z.output<typeof OpenShiftInput>,
): Promise<ShiftRow> {
  const open = await ctx.tx
    .selectFrom('payments.shift')
    .select(['userId', 'userName', 'drawer'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where((eb) => eb.or([eb('userId', '=', person.id), eb('drawer', '=', input.drawer)]))
    .execute()
  if (open.some((s) => s.userId === person.id)) throw conflict('shift_open', 'A shift is already open')
  const holder = open[0]
  if (holder) {
    throw conflict('drawer_in_use', 'Somebody else has this drawer', { name: holder.userName })
  }
  const before = await lastClosedOn(ctx, input.drawer)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('payments.shift')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      number: await ctx.nextNumber('payments.shift'),
      drawer: input.drawer,
      userId: person.id,
      userName: person.name,
      businessDay: await today(ctx),
      openedAt: ctx.now.toISOString(),
      openingFloatFils: input.floatFils,
    })
    .execute()
  const shift = (await shiftRow(ctx, id)) as ShiftRow
  // Only what is put in or taken out to make up the float moves money: the rest was already in the drawer.
  const change = input.floatFils - (before?.leftFils ?? 0)
  if (change !== 0) await writeMovement(ctx, shift, 'float', change, '')
  await ctx.audit('payments.shift_opened', {
    entity: 'shift',
    entityId: id,
    details: { drawer: input.drawer, floatFils: input.floatFils, name: person.name },
  })
  await ctx.live('payments', { id })
  return shift
}

export async function openShift(ctx: Ctx, input: z.output<typeof OpenShiftInput>): Promise<ShiftSummary> {
  if (ctx.actor.kind !== 'user' || !ctx.actor.id) throw invalid('person_needed', 'Sign in as yourself')
  await lockDrawers(ctx)
  return summaryOf(await startShift(ctx, { id: ctx.actor.id, name: ctx.actor.name }, input))
}

/** The shift, for its own person or for somebody who looks after shifts. */
async function ownShift(ctx: Ctx, id: string): Promise<ShiftRow> {
  await lockDrawers(ctx)
  // Held against money going into the drawer while it is counted or closed.
  const shift = await ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!shift) throw notFound('Shift')
  if (shift.userId !== ctx.actor.id) ctx.require('payments.shifts')
  if (shift.status === 'closed') throw conflict('shift_closed', 'This shift is already closed')
  return shift
}

/** The foreign notes a shift has taken, by currency. */
export async function foreignTaken(ctx: Ctx, shiftId: string) {
  const { rows } = await sql<{ currency: Currency; minor: number; fils: number }>`
    select foreign_currency as currency, sum(foreign_minor)::int as minor, sum(foreign_fils)::int as fils
    from payments.payment where shift_id = ${shiftId} and foreign_currency is not null
    group by foreign_currency order by foreign_currency`.execute(ctx.tx)
  return rows
}

/** One currency of a counted shift. */
interface ForeignCount {
  currency: Currency
  expectedMinor: number
  expectedFils: number
  countedMinor: number
  countedFils: number
}

const foreignOf = (row: ShiftRow) => (row.foreignCount ?? []) as ForeignCount[]
const total = (list: readonly ForeignCount[], key: 'expectedFils' | 'countedFils') =>
  list.reduce((s, c) => s + c[key], 0)

/** What the drawer of a shift should hold in dirhams now. Foreign notes are counted apart. */
export async function expectedCash(ctx: Ctx, shift: ShiftRow): Promise<number> {
  const { fils } = await sql<{ fils: number }>`
    select (
      -- Foreign notes went in instead of dirhams; their change went out of them.
      coalesce((select sum(amount_fils + tip_fils - coalesce(foreign_fils, 0)) from payments.payment
        where shift_id = ${shift.id} and method = 'cash'), 0)
      - coalesce((select sum(amount_fils + tip_fils + rounding_fils) from payments.refund
        where shift_id = ${shift.id} and method = 'cash'), 0)
      + coalesce((select sum(amount_fils) from payments.cash_movement
        where shift_id = ${shift.id} and kind <> 'float'), 0)
    )::int as fils`
    .execute(ctx.tx)
    .then((r) => r.rows[0] as { fils: number })
  return shift.openingFloatFils + fils
}

/** Sets what was counted beside what was taken. Counted notes are worth what the same notes were taken for. */
async function countForeign(
  ctx: Ctx,
  shiftId: string,
  counted: readonly { currency: Currency; minor: number }[],
): Promise<ForeignCount[]> {
  const taken = await foreignTaken(ctx, shiftId)
  const { currencies, coinFils } = await tillSettings(ctx)
  const codes = [
    ...new Set([...taken.map((x) => x.currency), ...counted.filter((c) => c.minor).map((c) => c.currency)]),
  ]
  return codes.map((currency) => {
    const expected = taken.find((x) => x.currency === currency) ?? { minor: 0, fils: 0 }
    const countedMinor = counted.filter((c) => c.currency === currency).reduce((s, c) => s + c.minor, 0)
    const rate = currencies.find((c) => c.code === currency)?.rateMicros ?? 0
    return {
      currency,
      expectedMinor: expected.minor,
      expectedFils: expected.fils,
      countedMinor,
      countedFils: expected.minor
        ? Math.round((countedMinor * expected.fils) / expected.minor)
        : foreignValueFils(countedMinor, rate, coinFils),
    }
  })
}

export async function countShift(
  ctx: Ctx,
  id: string,
  notes: { fils: number; count: number }[],
  foreignNotes: { currency: Currency; minor: number }[],
) {
  const shift = await ownShift(ctx, id)
  const countedFils = notes.reduce((sum, n) => sum + n.fils * n.count, 0)
  const expectedFils = await expectedCash(ctx, shift)
  const foreign = await countForeign(ctx, id, foreignNotes)
  await ctx.tx
    .updateTable('payments.shift')
    .set({ notes: JSON.stringify(notes), countedFils, expectedFils, foreignCount: JSON.stringify(foreign) })
    .where('id', '=', id)
    .execute()
  // Every count is logged: counting again until it fits shows.
  await ctx.audit('payments.drawer_counted', {
    entity: 'shift',
    entityId: id,
    details: { countedFils, expectedFils, notes, foreign },
  })
  await ctx.live('payments', { id })
  const foreignCountedFils = total(foreign, 'countedFils')
  const differenceFils = countedFils - expectedFils + foreignCountedFils - total(foreign, 'expectedFils')
  const { explainAboveFils } = await tillSettings(ctx)
  return {
    countedFils,
    foreignCountedFils,
    differenceFils,
    needsReason: Math.abs(differenceFils) > explainAboveFils,
    mayTakeOver: (await colleaguesWho(ctx, 'payments.take', ctx.branch)).filter((p) => p.id !== shift.userId),
  }
}

/** openTabsSeen: the person closing has been shown what is still open and said yes. */
type CloseGuard = (ctx: Ctx, close: { openTabsSeen: boolean }) => Promise<void>
const closeGuards = new Map<string, CloseGuard>()

/** A module with something that must be dealt with before a night's drawer is closed refuses until it is. */
export function guardShiftClose(name: string, guard: CloseGuard): void {
  closeGuards.set(name, guard)
}

export async function closeShift(
  ctx: Ctx,
  id: string,
  input: z.output<typeof CloseShiftInput>,
): Promise<ShiftSummary> {
  const shift = await ownShift(ctx, id)
  const { countedFils, expectedFils } = shift
  if (countedFils === null || expectedFils === null) throw conflict('count_first', 'Count the drawer first')
  if (input.handOverTo) {
    const heirs = await colleaguesWho(ctx, 'payments.take', ctx.branch)
    if (!heirs.some((p) => p.id === input.handOverTo)) {
      throw invalid('cannot_take_over', 'This person takes no money in this branch')
    }
  }
  for (const guard of closeGuards.values()) await guard(ctx, { openTabsSeen: input.openTabsSeen === true })
  const foreign = foreignOf(shift)
  const movedAbroad = (await foreignTaken(ctx, id)).some(
    (x) => foreign.find((c) => c.currency === x.currency)?.expectedMinor !== x.minor,
  )
  if (movedAbroad || (await expectedCash(ctx, shift)) !== expectedFils) {
    throw conflict('count_again', 'Money moved since you counted. Count the drawer again')
  }
  if (input.toSafeFils > countedFils) {
    throw invalid('more_than_counted', 'That is more than was counted')
  }
  const { explainAboveFils } = await tillSettings(ctx)
  const [expectedAll, countedAll] = [
    expectedFils + total(foreign, 'expectedFils'),
    countedFils + total(foreign, 'countedFils'),
  ]
  const differenceFils = countedAll - expectedAll
  const reason = input.reason || null
  if (Math.abs(differenceFils) > explainAboveFils && !reason) {
    throw invalid('reason_required', 'Say why the drawer is different', { differenceFils })
  }
  const leftFils = countedFils - input.toSafeFils
  await ctx.tx
    .updateTable('payments.shift')
    .set({
      status: 'closed',
      differenceReason: reason,
      leftFils,
      closedAt: ctx.now.toISOString(),
      closedBy: ctx.actor.id,
      closedByName: ctx.actor.name,
    })
    .where('id', '=', id)
    .execute()
  await ctx.emit('payments.shift_closed', {
    shiftId: id,
    staffId: shift.userId,
    deviceId: ctx.actor.deviceId,
    businessDay: shift.businessDay,
    expectedCashFils: expectedAll,
    countedCashFils: countedAll,
  })
  // Foreign notes never stay in the drawer: the next person starts with dirhams.
  const abroad = total(foreign, 'countedFils')
  if (abroad > 0) await cashMoved(ctx, shift, 'safe_drop', ctx.newId(), -abroad, 'Foreign notes to the safe')
  if (input.toSafeFils > 0) {
    await cashMoved(ctx, shift, 'safe_drop', ctx.newId(), -input.toSafeFils, 'Closing the shift')
  }
  await ctx.audit('payments.shift_closed', {
    entity: 'shift',
    entityId: id,
    details: { countedFils, expectedFils, differenceFils, reason, name: shift.userName },
  })
  if (Math.abs(differenceFils) > explainAboveFils) {
    await ctx.notify({
      kind: 'payments.cash_difference',
      severity: 'warning',
      permission: 'payments.shifts',
      params: { amountFils: differenceFils, name: shift.userName },
      link: '/money/shifts',
      dedupeKey: `payments.difference:${id}`,
    })
  }
  if (input.handOverTo) {
    const next = (await listNames(ctx)).find((p) => p.id === input.handOverTo && p.active)
    if (!next) throw notFound('Person')
    await startShift(ctx, next, { drawer: shift.drawer, floatFils: leftFils })
  }
  await ctx.live('payments', { id })
  return summaryOf((await shiftRow(ctx, id)) as ShiftRow)
}

/** Opens the drawer without a sale, or takes money in or out of it. */
export async function useDrawer(ctx: Ctx, input: z.output<typeof DrawerInput>): Promise<void> {
  await lockDrawers(ctx)
  const shift = await requireShift(ctx)
  const { kind, reason } = input
  if (kind !== 'no_sale' && input.amountFils === 0) {
    throw invalid('bad_amount', 'The amount must be more than nothing')
  }
  if (kind === 'pay_out') {
    const { payOutLimitFils } = await tillSettings(ctx)
    await allowAmount(ctx, input.amountFils, payOutLimitFils, 'payments.drawer_large')
  }
  const amount = kind === 'no_sale' ? 0 : kind === 'pay_in' ? input.amountFils : -input.amountFils
  await writeMovement(ctx, shift, kind, amount, reason)
  await openDrawer(ctx, { reason: kind })
  await ctx.audit(`payments.${kind}`, {
    entity: 'shift',
    entityId: shift.id,
    details: { amountFils: input.amountFils, reason },
  })
  await ctx.live('payments', { id: shift.id })
}
