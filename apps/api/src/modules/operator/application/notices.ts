import type { Notice, NoticeInput } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import { type Tx, withSystem } from '../../../platform/db.ts'
import { drills } from '../../../platform/drills.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { QUIET_HOURS, quietWork } from '../domain/notice.ts'
import type { StaffCtx } from './staff-context.ts'

const toNotice = (r: {
  id: string
  kind: string
  titleEn: string
  titleAr: string
  bodyEn: string
  bodyAr: string
  startsAt: string
  endsAt: string | null
  emergency: boolean
  resolvedAt: string | null
}): Notice => ({
  id: r.id,
  kind: r.kind as Notice['kind'],
  titleEn: r.titleEn,
  titleAr: r.titleAr,
  bodyEn: r.bodyEn,
  bodyAr: r.bodyAr,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  emergency: r.emergency,
  resolvedAt: r.resolvedAt,
})

/** What applies now or is coming: not resolved, and not over. */
export async function current(tx: Tx, now: Date): Promise<Notice[]> {
  const rows = await tx
    .selectFrom('operator.notice')
    .selectAll()
    .where('resolvedAt', 'is', null)
    .where((eb) => eb.or([eb('endsAt', 'is', null), eb('endsAt', '>', now.toISOString())]))
    .orderBy('startsAt')
    .execute()
  return rows.map(toNotice)
}

const PAST_DAYS = 30

/** What went wrong lately and is over: customers ask about it after the fact. */
async function past(tx: Tx, now: Date): Promise<Notice[]> {
  const since = new Date(now.getTime() - PAST_DAYS * 86_400_000).toISOString()
  const rows = await tx
    .selectFrom('operator.notice')
    .selectAll()
    .where('kind', '=', 'incident')
    .where((eb) => eb.or([eb('resolvedAt', '>', since), eb('endsAt', '>', since)]))
    .where((eb) => eb.or([eb('resolvedAt', 'is not', null), eb('endsAt', '<=', now.toISOString())]))
    .orderBy('startsAt', 'desc')
    .limit(20)
    .execute()
  return rows.map(toNotice)
}

export async function listNotices(staff: StaffCtx): Promise<Notice[]> {
  staff.require('customers_view')
  const rows = await staff.tx
    .selectFrom('operator.notice')
    .selectAll()
    .orderBy('startsAt', 'desc')
    .limit(100)
    .execute()
  return rows.map(toNotice)
}

export async function saveNotice(staff: StaffCtx, id: string, input: NoticeInput): Promise<Notice> {
  staff.requireSeller('messages')
  const { startsAt, endsAt } = input
  if (endsAt && endsAt <= startsAt) throw invalid('notice_backwards', 'It ends before it starts')
  if (input.kind === 'maintenance' && !input.emergency) {
    if (!endsAt) throw invalid('work_needs_end', 'Say when the planned work ends')
    if (!quietWork(new Date(startsAt), new Date(endsAt), UAE_OFFSET_MINUTES)) {
      const { from, to } = QUIET_HOURS
      throw invalid('work_in_service', `Planned work stays between ${from}:00 and ${to}:00, UAE time`)
    }
  }
  const values = { ...input, endsAt: endsAt ?? null }
  const row = await staff.tx
    .insertInto('operator.notice')
    .values({ id, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .returningAll()
    .executeTakeFirstOrThrow()
  await staff.log('notice_saved', { details: { kind: input.kind, title: input.titleEn } })
  await tellEverybody(staff)
  return toNotice(row)
}

export async function resolveNotice(staff: StaffCtx, id: string) {
  staff.requireSeller('messages')
  const row = await staff.tx
    .updateTable('operator.notice')
    .set({ resolvedAt: staff.now.toISOString() })
    .where('id', '=', id)
    .where('resolvedAt', 'is', null)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Message')
  await staff.log('notice_resolved', { details: { id } })
  await tellEverybody(staff)
  return { ok: true as const }
}

/** Open screens of every company show or drop the message at once. */
async function tellEverybody(staff: StaffCtx): Promise<void> {
  await sql`select pg_notify('mf_live', json_build_object('companyId', id, 'topic', 'operator', 'branchId', null)::text)
    from identity.company where status <> 'closed'`.execute(staff.tx)
}

const LATE_MS = 5 * 60_000

/** For the public status page. Only what the server can tell about itself. */
export async function status(services: Services, now: Date) {
  // Read from the tools' own files, so it is known even when the database is not.
  const inOrder = (await drills()?.backupsInOrder(services)) ?? null
  const backups = inOrder === null ? [] : [{ name: 'backups' as const, ok: inOrder }]
  try {
    return await withSystem(services.db, async (tx) => {
      const late = await tx
        .selectFrom('platform.eventDelivery')
        .select('id')
        .where('status', '=', 'pending')
        .where('nextAttemptAt', '<', new Date(now.getTime() - LATE_MS).toISOString())
        .limit(1)
        .executeTakeFirst()
      return {
        checks: [
          { name: 'service' as const, ok: true },
          { name: 'database' as const, ok: true },
          { name: 'background' as const, ok: !late },
          ...backups,
        ],
        notices: await current(tx, now),
        past: await past(tx, now),
      }
    })
  } catch (error) {
    services.log.error({ err: error }, 'The status page could not reach the database')
    return {
      checks: [
        { name: 'service' as const, ok: true },
        { name: 'database' as const, ok: false },
        { name: 'background' as const, ok: false },
        ...backups,
      ],
      notices: [],
      past: [],
    }
  }
}
