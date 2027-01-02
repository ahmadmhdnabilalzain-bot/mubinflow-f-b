/**
 * A new colleague's first shift. A manager starts it; the person confirms the short tasks on their own page, while
 * clocking in and the sale on the practice till are seen by the system itself; the manager signs when all are done.
 */
import type { BodyOf, FirstDay, FirstDayTask, Job, peopleApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { practisedSteps } from '../../ordering/index.ts'
import { firstDayTasks, taskHow } from '../domain/first-day.ts'
import type { StaffRow } from '../infrastructure/mappers.ts'
import { allStaff, myStaff, requireMe } from './common.ts'

/** Whoever started longer ago than this is no longer offered a first shift. */
const NEW_DAYS = 30

const person = (s: StaffRow) => ({ id: s.id, name: s.name, nameAr: s.nameAr, job: s.job as Job })

const days = (ctx: Ctx) => ctx.tx.selectFrom('people.firstDay').selectAll().where('branchId', '=', ctx.branch)

type DayRow = Awaited<ReturnType<ReturnType<typeof days>['execute']>>[number]

async function view(ctx: Ctx, row: DayRow, staff: StaffRow): Promise<FirstDay> {
  const ticks = await ctx.tx
    .selectFrom('people.firstDayTick')
    .select('task')
    .where('branchId', '=', ctx.branch)
    .where('firstDayId', '=', row.id)
    .execute()
  const signed = await ctx.tx
    .selectFrom('people.firstDaySignoff')
    .select(['byName', 'at'])
    .where('branchId', '=', ctx.branch)
    .where('firstDayId', '=', row.id)
    .executeTakeFirst()
  const clocked = await ctx.tx
    .selectFrom('people.punch')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('staffId', '=', staff.id)
    .where('kind', '=', 'in')
    // Somebody may clock in first and be shown their tasks after.
    .where('day', '>=', addDays(localDate(new Date(row.startedAt)), -1))
    .limit(1)
    .executeTakeFirst()
  const till = staff.userId
    ? await practisedSteps(ctx, staff.userId, row.startedAt)
    : { ordered: false, sent: false, paid: false }
  const seen: Partial<Record<FirstDayTask, boolean>> = {
    clock: !!clocked,
    practice_order: till.ordered,
    practice_send: till.sent,
    practice_pay: till.paid,
  }
  return {
    id: row.id,
    staff: person(staff),
    startedAt: row.startedAt,
    startedBy: row.startedBy,
    tasks: firstDayTasks(staff.job as Job).map((key) => ({
      key,
      how: taskHow(key),
      done: seen[key] ?? ticks.some((t) => t.task === key),
    })),
    signed: signed ? { by: signed.byName, at: signed.at } : null,
  }
}

export async function myFirstDay(ctx: Ctx): Promise<{ firstDay: FirstDay | null }> {
  const me = await myStaff(ctx)
  if (!me) return { firstDay: null }
  const row = await days(ctx)
    .where('staffId', '=', me.id)
    .orderBy('startedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  if (!row) return { firstDay: null }
  const day = await view(ctx, row, me)
  return { firstDay: day.signed ? null : day }
}

export async function tickFirstDay(ctx: Ctx, id: string, task: FirstDayTask) {
  const me = await requireMe(ctx)
  const row = await days(ctx).where('id', '=', id).where('staffId', '=', me.id).executeTakeFirst()
  if (!row) throw notFound('First shift')
  if (taskHow(task) !== 'tick' || !firstDayTasks(me.job as Job).includes(task)) {
    throw invalid('first_day_seen', 'This task is done on the till or the clock, not ticked')
  }
  await ctx.tx
    .insertInto('people.firstDayTick')
    .values({
      id: sql<string>`platform.stable_id('people.first_day_tick', ${id}::text, ${task}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      firstDayId: id,
      task,
      byName: me.name,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('people.first_day')
  return { ok: true as const }
}

const branchStaff = async (ctx: Ctx) =>
  (await allStaff(ctx)).filter((s) => !s.endDate && s.branchIds.includes(ctx.branch))

export async function firstDays(ctx: Ctx) {
  const staff = await allStaff(ctx)
  const since = new Date(ctx.now.getTime() - NEW_DAYS * 86_400_000).toISOString()
  const rows = await days(ctx).where('startedAt', '>', since).orderBy('startedAt', 'desc').execute()
  const items: FirstDay[] = []
  for (const row of rows) {
    const who = staff.find((s) => s.id === row.staffId)
    if (who) items.push(await view(ctx, row, who))
  }
  const had = await days(ctx).execute()
  const newFrom = addDays(localDate(ctx.now), -NEW_DAYS)
  const waiting = (await branchStaff(ctx))
    .filter((s) => s.userId && s.startDate >= newFrom && !had.some((d) => d.staffId === s.id))
    .map((s) => ({ ...person(s), startDate: s.startDate }))
  return { items, waiting }
}

export async function startFirstDay(ctx: Ctx, input: BodyOf<typeof peopleApi.startFirstDay>) {
  const staff = (await branchStaff(ctx)).find((s) => s.id === input.staffId)
  if (!staff) throw notFound('Staff member')
  if (!staff.userId) throw invalid('first_day_no_sign_in', 'Give this person a sign-in first')
  await ctx.lock(`people.first_day:${staff.id}`)
  if (await days(ctx).where('staffId', '=', staff.id).executeTakeFirst()) return { ok: true as const }
  await ctx.tx
    .insertInto('people.firstDay')
    .values({
      id: input.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      staffId: staff.id,
      startedBy: ctx.actor.name,
      startedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('people.first_day_started', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name },
  })
  await ctx.live('people.first_day')
  return { ok: true as const }
}

export async function signFirstDay(ctx: Ctx, id: string) {
  const row = await days(ctx).where('id', '=', id).executeTakeFirst()
  const staff = row && (await allStaff(ctx)).find((s) => s.id === row.staffId)
  if (!row || !staff) throw notFound('First shift')
  if (staff.userId === ctx.actor.id)
    throw invalid('own_request', 'Someone else has to approve your own request')
  await ctx.lock(`people.first_day:${staff.id}`)
  const day = await view(ctx, row, staff)
  if (day.signed) return { ok: true as const }
  if (day.tasks.some((t) => !t.done)) throw invalid('first_day_open', 'Some tasks are not done yet')
  await ctx.tx
    .insertInto('people.firstDaySignoff')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      firstDayId: id,
      byUserId: ctx.actor.id as string,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.audit('people.first_day_signed', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name },
  })
  await ctx.live('people.first_day')
  return { ok: true as const }
}
