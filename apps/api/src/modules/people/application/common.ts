import type { HolidayYearView, Permission, PunchKind } from '@mubinflow/contracts'
import { holidayYear } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden, invalid, notFound } from '../../../platform/errors.ts'
import type { LeaveSpan } from '../domain/leave.ts'
import type { StaffRow } from '../infrastructure/mappers.ts'

/** Branches in which the person holds a permission. Null means every branch. */
export function branchesWith(ctx: Ctx, permission: Permission): Set<string> | null {
  if (ctx.actor.kind === 'system' || ctx.actor.everywhere.has(permission)) return null
  return new Set([...ctx.actor.byBranch].filter(([, held]) => held.has(permission)).map(([id]) => id))
}

/** Payroll and company-wide settings are for people whose role covers every branch. */
export function requireEverywhere(ctx: Ctx, permission: Permission): void {
  if (branchesWith(ctx, permission) !== null) throw forbidden(permission)
}

export const reaches = (allowed: Set<string> | null, staff: Pick<StaffRow, 'branchIds'>): boolean =>
  allowed === null || staff.branchIds.some((b) => allowed.has(b))

/** Staff with their terms. A venue server holds no terms, so there they read as the defaults. */
const staffRows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('people.staff as s')
    .leftJoin('people.staffTerms as t', 't.staffId', 's.id')
    .selectAll('s')
    .select((eb) => [
      't.nationality',
      eb.fn.coalesce('t.skilled', sql.lit(false)).as('skilled'),
      eb.fn.coalesce('t.tipPoints', sql.lit(1)).as('tipPoints'),
      eb.fn.coalesce('t.commissionBp', sql.lit(0)).as('commissionBp'),
    ])

export async function allStaff(ctx: Ctx): Promise<StaffRow[]> {
  return staffRows(ctx).orderBy('s.name').orderBy('s.id').execute()
}

export const findStaff = (ctx: Ctx, id: string): Promise<StaffRow | undefined> =>
  staffRows(ctx).where('s.id', '=', id).executeTakeFirst()

export async function staffFor(ctx: Ctx, permission: Permission): Promise<StaffRow[]> {
  const allowed = branchesWith(ctx, permission)
  return (await allStaff(ctx)).filter((s) => reaches(allowed, s))
}

/** One staff member, only when the person asking may see them under this permission. */
export async function requireStaff(ctx: Ctx, id: string, permission: Permission): Promise<StaffRow> {
  const row = await findStaff(ctx, id)
  if (!row || !reaches(branchesWith(ctx, permission), row)) throw notFound('Staff member')
  return row
}

/** The staff file of whoever is signed in. */
export async function myStaff(ctx: Ctx): Promise<StaffRow | null> {
  if (ctx.actor.kind !== 'user' || !ctx.actor.id) return null
  const row = await staffRows(ctx).where('s.userId', '=', ctx.actor.id).executeTakeFirst()
  return row ?? null
}

export async function requireMe(ctx: Ctx): Promise<StaffRow> {
  const me = await myStaff(ctx)
  if (!me) throw invalid('not_staff', 'Your sign-in is not linked to a staff file yet. Ask your manager.')
  return me
}

/** Opens sealed values, keeping the gaps where nothing is stored. */
export async function unsealEach(
  ctx: Ctx,
  sealed: readonly (string | null | undefined)[],
): Promise<(string | null)[]> {
  const opened = await ctx.unseal(sealed.filter((s): s is string => !!s))
  let next = 0
  return sealed.map((s) => (s ? (opened[next++] ?? null) : null))
}

/** Nobody approves their own request, except the owner who has nobody above them. */
export function refuseOwn(ctx: Ctx, staff: Pick<StaffRow, 'userId'>): void {
  if (staff.userId && staff.userId === ctx.actor.id && !ctx.actor.everywhere.has('identity.manage_company')) {
    throw invalid('own_request', 'Someone else has to approve your own request')
  }
}

export interface PunchRow {
  id: string
  staffId: string
  branchId: string
  day: string
  kind: PunchKind
  at: string
  source: 'device' | 'phone' | 'correction'
  voidsId: string | null
  voided: boolean
}

/** Punches of a stretch of days, oldest first, each marked when a correction cancelled it. */
export async function punches(
  ctx: Ctx,
  where: { from: string; to: string; staffId?: string; branchId?: string },
): Promise<PunchRow[]> {
  let query = ctx.tx
    .selectFrom('people.punch')
    .select(['id', 'staffId', 'branchId', 'day', 'kind', 'at', 'source', 'voidsId'])
    .where('day', '>=', where.from)
    .where('day', '<=', where.to)
    .orderBy('at')
    .orderBy('id')
  if (where.staffId) query = query.where('staffId', '=', where.staffId)
  if (where.branchId) query = query.where('branchId', '=', where.branchId)
  const rows = await query.execute()
  const voided = new Set(rows.map((r) => r.voidsId).filter(Boolean))
  return rows
    .filter((r) => r.voidsId === null)
    .map((r) => ({
      ...r,
      kind: r.kind as PunchKind,
      source: r.source as PunchRow['source'],
      voided: voided.has(r.id),
    }))
}

export async function approvedLeave(
  ctx: Ctx,
  staffId?: string,
): Promise<(LeaveSpan & { staffId: string })[]> {
  let query = ctx.tx
    .selectFrom('people.leaveRequest')
    .select(['staffId', 'kind', 'fromDate as from', 'toDate as to', 'typePaid as paid'])
    .where('status', '=', 'approved')
    .orderBy('fromDate')
  if (staffId) query = query.where('staffId', '=', staffId)
  return (await query.execute()) as (LeaveSpan & { staffId: string })[]
}

/** The company's holidays and Ramadan for a year, or the built-in estimate until it confirms them. */
export async function holidaysOf(ctx: Ctx, year: number): Promise<HolidayYearView> {
  const own = await ctx.tx
    .selectFrom('people.holidayYear')
    .selectAll()
    .where('year', '=', year)
    .executeTakeFirst()
  const builtIn = holidayYear(year)
  if (own) {
    return {
      year,
      days: own.days as HolidayYearView['days'],
      ramadanFrom: own.ramadanFrom,
      ramadanTo: own.ramadanTo,
      confirmed: true,
      source: builtIn?.source ?? '',
    }
  }
  return {
    year,
    days: builtIn?.days ?? [],
    ramadanFrom: builtIn?.ramadan.from ?? null,
    ramadanTo: builtIn?.ramadan.to ?? null,
    confirmed: false,
    source: builtIn?.source ?? '',
  }
}

/** Holidays and Ramadan around a stretch of days, which may cross a new year. */
export async function calendar(ctx: Ctx, from: string, to: string) {
  const years = [await holidaysOf(ctx, Number(from.slice(0, 4)))]
  if (to.slice(0, 4) !== from.slice(0, 4)) years.push(await holidaysOf(ctx, Number(to.slice(0, 4))))
  const days = years.flatMap((y) => y.days)
  return {
    holidays: new Map(days.map((d) => [d.date, d])),
    isRamadan: (day: string) =>
      years.some((y) => !!y.ramadanFrom && !!y.ramadanTo && day >= y.ramadanFrom && day <= y.ramadanTo),
    ramadan: (year: string) => {
      const y = years.find((v) => String(v.year) === year)
      return y?.ramadanFrom && y.ramadanTo ? { from: y.ramadanFrom, to: y.ramadanTo } : null
    },
  }
}
