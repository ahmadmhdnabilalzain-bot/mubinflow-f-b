/**
 * One-minute lessons that follow mistakes. A cancellation marked "entered by mistake" brings the person who made it
 * a few lines on checking an order; a manager can give any lesson by hand. The words are the product's own, in each
 * person's language, and the person says when they have read them.
 */
import type { BodyOf, EventPayload, Lesson, LessonTopic, peopleApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { allStaff, myStaff, requireMe } from './common.ts'

/** The jobs that enter orders. Somebody else who cancels a line is putting another's mistake right. */
const TAKES_ORDERS = new Set(['waiter', 'cashier', 'bartender', 'barista', 'host'])
/** The same lesson is not brought again sooner than this. */
const QUIET_DAYS = 7

async function give(
  ctx: Ctx,
  to: { staffId: string; branchId: string; userId: string | null },
  topic: LessonTopic,
  sourceId: string,
  givenBy: string | null,
) {
  await ctx.lock(`people.lesson:${to.staffId}`)
  const recent = await ctx.tx
    .selectFrom('people.lesson')
    .select('id')
    .where('staffId', '=', to.staffId)
    .where('topic', '=', topic)
    .where((eb) =>
      eb.or([
        eb('readAt', 'is', null),
        eb('givenAt', '>', new Date(ctx.now.getTime() - QUIET_DAYS * 86_400_000).toISOString()),
      ]),
    )
    .executeTakeFirst()
  // A manager who asks again means it. A mistake does not nag.
  if (recent && givenBy === null) return
  await ctx.tx
    .insertInto('people.lesson')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: to.branchId,
      staffId: to.staffId,
      topic,
      sourceId,
      givenBy,
      givenAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'sourceId']).doNothing())
    .execute()
  if (to.userId) await ctx.notify({ kind: 'people.lesson', userId: to.userId, link: '/my' })
  await ctx.live('people.lessons', { branchId: to.branchId })
}

export async function lessonForMistake(ctx: Ctx, line: EventPayload<'ordering.line_voided'>) {
  if (!line.mistake || !line.byId) return
  const person = (await allStaff(ctx)).find((s) => s.userId === line.byId && !s.endDate)
  if (!person || !TAKES_ORDERS.has(person.job)) return
  await give(
    ctx,
    { staffId: person.id, branchId: ctx.branch, userId: person.userId },
    'entry',
    line.line.lineId,
    null,
  )
}

export async function giveLesson(ctx: Ctx, input: BodyOf<typeof peopleApi.giveLesson>) {
  const person = (await allStaff(ctx)).find((s) => s.id === input.staffId && s.branchIds.includes(ctx.branch))
  if (!person) throw notFound('Staff member')
  await give(
    ctx,
    { staffId: person.id, branchId: ctx.branch, userId: person.userId },
    input.topic,
    input.id,
    ctx.actor.name,
  )
  await ctx.audit('people.lesson_given', {
    entity: 'staff',
    entityId: person.id,
    details: { topic: input.topic },
  })
  return { ok: true as const }
}

const rows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('people.lesson')
    .select(['id', 'staffId', 'topic', 'givenBy', 'givenAt', 'readAt'])
    .orderBy('givenAt', 'desc')
    .orderBy('id')

const toLesson = (r: Awaited<ReturnType<ReturnType<typeof rows>['execute']>>[number]): Lesson => ({
  ...r,
  topic: r.topic as LessonTopic,
})

export async function branchLessons(ctx: Ctx): Promise<Lesson[]> {
  return (await rows(ctx).where('branchId', '=', ctx.branch).limit(100).execute()).map(toLesson)
}

export async function myLessons(ctx: Ctx): Promise<Lesson[]> {
  const me = await myStaff(ctx)
  if (!me) return []
  return (await rows(ctx).where('staffId', '=', me.id).limit(20).execute()).map(toLesson)
}

export async function readLesson(ctx: Ctx, id: string) {
  const me = await requireMe(ctx)
  const done = await ctx.tx
    .updateTable('people.lesson')
    .set((eb) => ({ readAt: eb.fn.coalesce('readAt', eb.val(ctx.now.toISOString())) }))
    .where('id', '=', id)
    .where('staffId', '=', me.id)
    .returning('branchId')
    .executeTakeFirst()
  if (!done) throw notFound('Lesson')
  await ctx.live('people.lessons', { branchId: done.branchId })
  return { ok: true as const }
}
