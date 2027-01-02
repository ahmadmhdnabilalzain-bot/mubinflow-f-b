import type {
  Announcement,
  AnnouncementInput,
  AnnouncementReaders,
  AnnouncementText,
  Job,
  MyAnnouncement,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { listBranches } from '../../identity/index.ts'
import { audienceOf } from '../domain/audience.ts'
import { type StaffRow, toPerson } from '../infrastructure/mappers.ts'
import { allStaff, branchesWith, myStaff, requireMe } from './common.ts'

const rows = (ctx: Ctx) => ctx.tx.selectFrom('people.announcement').selectAll()

const reads = async (ctx: Ctx, announcementIds: string[]) =>
  announcementIds.length === 0
    ? []
    : ctx.tx
        .selectFrom('people.announcementRead')
        .select(['announcementId', 'staffId', 'at'])
        .where('announcementId', 'in', announcementIds)
        .execute()

/** The team a manager of some branches is told about: their own people. */
const oversees = (allowed: Set<string> | null, staff: StaffRow[]) =>
  allowed === null ? staff : staff.filter((s) => s.branchIds.some((b) => allowed.has(b)))

const working = (ctx: Ctx, staff: StaffRow[]) => {
  const today = localDate(ctx.now)
  return staff.filter((s) => !s.endDate || s.endDate >= today)
}

/** A manager of some branches sees what was sent to them and to everybody. */
const visible = (allowed: Set<string> | null, branchId: string | null) =>
  allowed === null || branchId === null || allowed.has(branchId)

async function requireAnnouncement(ctx: Ctx, id: string) {
  const row = await rows(ctx).where('id', '=', id).executeTakeFirst()
  if (!row || !visible(branchesWith(ctx, 'people.announce'), row.branchId)) throw notFound('Message')
  return row
}

export async function list(ctx: Ctx): Promise<Announcement[]> {
  const allowed = branchesWith(ctx, 'people.announce')
  const found = (
    await rows(ctx).orderBy('createdAt', 'desc').orderBy('id', 'desc').limit(100).execute()
  ).filter((r) => visible(allowed, r.branchId))
  const staff = oversees(allowed, working(ctx, await allStaff(ctx)))
  const seen = await reads(
    ctx,
    found.map((r) => r.id),
  )
  return found.map((r) => {
    const audience = audienceOf(r, staff)
    const ids = new Set(audience.map((s) => s.id))
    return {
      id: r.id,
      texts: r.texts as AnnouncementText[],
      branchId: r.branchId,
      job: r.job as Job | null,
      by: r.createdByName,
      at: r.createdAt,
      withdrawn: r.withdrawnAt !== null,
      read: seen.filter((x) => x.announcementId === r.id && ids.has(x.staffId)).length,
      audience: audience.length,
    }
  })
}

export async function readers(ctx: Ctx, id: string): Promise<AnnouncementReaders> {
  const row = await requireAnnouncement(ctx, id)
  const allowed = branchesWith(ctx, 'people.announce')
  const audience = audienceOf(row, oversees(allowed, working(ctx, await allStaff(ctx))))
  const seen = new Map((await reads(ctx, [id])).map((r) => [r.staffId, r.at]))
  return {
    read: audience.flatMap((s) => {
      const at = seen.get(s.id)
      return at ? [{ ...toPerson(s), at }] : []
    }),
    unread: audience.filter((s) => !seen.has(s.id)).map(toPerson),
  }
}

export async function publish(ctx: Ctx, id: string, input: AnnouncementInput) {
  const allowed = branchesWith(ctx, 'people.announce')
  // A message to everybody needs the right everywhere.
  if (allowed && (!input.branchId || !allowed.has(input.branchId))) throw notFound('Branch')
  if (input.branchId && !(await listBranches(ctx)).some((b) => b.id === input.branchId)) {
    throw notFound('Branch')
  }
  const inserted = await ctx.tx
    .insertInto('people.announcement')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      job: input.job,
      texts: json(input.texts),
      createdBy: ctx.actor.id,
      createdByName: ctx.actor.name,
      createdAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.column('id').doNothing())
    .returning('id')
    .executeTakeFirst()
  // Sent twice, such as after a lost connection: it is already there.
  if (!inserted) return { ok: true as const }
  const title = input.texts.find((t) => t.lang === 'en')?.title ?? input.texts[0]?.title ?? ''
  for (const person of audienceOf(input, working(ctx, await allStaff(ctx)))) {
    if (!person.userId || person.userId === ctx.actor.id) continue
    await ctx.notify({
      kind: 'people.announcement',
      userId: person.userId,
      branchId: input.branchId,
      params: { title },
      link: '/my',
      dedupeKey: `people.announce:${id}:${person.userId}`,
    })
  }
  await ctx.audit('people.announcement_sent', {
    entity: 'announcement',
    entityId: id,
    details: { title },
  })
  await ctx.live('people.announcements', { id, branchId: input.branchId })
  return { ok: true as const }
}

export async function withdraw(ctx: Ctx, id: string) {
  const row = await requireAnnouncement(ctx, id)
  const allowed = branchesWith(ctx, 'people.announce')
  if (allowed && (!row.branchId || !allowed.has(row.branchId))) throw notFound('Message')
  if (row.withdrawnAt) throw conflict('already_withdrawn', 'This message was already taken back')
  await ctx.tx
    .updateTable('people.announcement')
    .set({ withdrawnAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.audit('people.announcement_withdrawn', { entity: 'announcement', entityId: id })
  await ctx.live('people.announcements', { id, branchId: row.branchId })
  return { ok: true as const }
}

export async function mine(ctx: Ctx): Promise<MyAnnouncement[]> {
  const me = await myStaff(ctx)
  if (!me) return []
  const found = (
    await rows(ctx)
      .where('withdrawnAt', 'is', null)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .execute()
  )
    .filter((r) => audienceOf(r, [me]).length > 0)
    .slice(0, 30)
  const seen = new Map(
    (
      await reads(
        ctx,
        found.map((r) => r.id),
      )
    )
      .filter((r) => r.staffId === me.id)
      .map((r) => [r.announcementId, r.at]),
  )
  return found.map((r) => ({
    id: r.id,
    texts: r.texts as AnnouncementText[],
    by: r.createdByName,
    at: r.createdAt,
    readAt: seen.get(r.id) ?? null,
  }))
}

export async function markRead(ctx: Ctx, id: string) {
  const me = await requireMe(ctx)
  const row = await rows(ctx).where('id', '=', id).executeTakeFirst()
  if (!row || audienceOf(row, [me]).length === 0) throw notFound('Message')
  await ctx.tx
    .insertInto('people.announcementRead')
    .values({
      // The same id on every server, so reading it at the till and on the phone is one reading.
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${id}::text, ${me.id}::text)`,
      companyId: ctx.companyId,
      announcementId: id,
      staffId: me.id,
      at: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.live('people.announcements', { id, branchId: null })
  return { ok: true as const }
}
