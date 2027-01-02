import type { ThreadFilter, ThreadSummary } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { guestContact } from '../../guests/index.ts'
import { listNames } from '../../identity/index.ts'
import { hasMissedCall, isDone, isSnoozed } from '../domain/thread.ts'
import { stableId } from '../infrastructure/stable.ts'

export function readPhone(raw: string): string {
  const phone = normalisePhone(raw)
  if (!phone) throw invalid('phone_invalid', `${raw} is not a phone number`, { phone: raw })
  return phone
}

/** The one thread of a number in this branch, made if needed. Only adds what was not known: never rewrites. */
export async function ensureThread(
  ctx: Ctx,
  phone: string,
  about: { name?: string | null; guestId?: string | null } = {},
): Promise<string> {
  const id = await stableId(ctx, 'inbox.thread', ctx.branch, phone)
  await ctx.lock(`inbox.thread:${id}`)
  const row = await ctx.tx
    .selectFrom('inbox.thread')
    .select(['name', 'guestId'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (row?.guestId && row.name) return id
  const guest = await guestContact(ctx, about.guestId ? { id: about.guestId } : { phone })
  const name = row?.name ?? guest?.name ?? (about.name?.trim().slice(0, 120) || null)
  const guestId = row?.guestId ?? guest?.id ?? null
  if (!row) {
    await ctx.tx
      .insertInto('inbox.thread')
      .values({ id, companyId: ctx.companyId, branchId: ctx.branch, phone, name, guestId })
      .onConflict((c) => c.doNothing())
      .execute()
  } else if (name !== row.name || guestId !== row.guestId) {
    await ctx.tx.updateTable('inbox.thread').set({ name, guestId }).where('id', '=', id).execute()
  }
  return id
}

export async function getThreadRow(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('inbox.thread')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Conversation')
  return row
}

interface Facts {
  id: string
  phone: string
  name: string | null
  guestId: string | null
  assigneeId: string | null
  assigneeName: string | null
  doneAt: string | null
  snoozedUntil: string | null
  snoozedAt: string | null
  needsPersonAt: string | null
  /** The latest thing from the guest that wants an answer: a message or a missed call. */
  lastIncomingAt: string | null
  lastOutgoingAt: string | null
  lastMissedAt: string | null
  unread: number
  lastBody: string | null
  lastChannel: string | null
  lastDirection: string | null
  lastKind: string | null
  lastAt: string | null
}

const iso = (value: unknown) => (value === null ? null : new Date(value as string).toISOString())

/** Every thread of the branch that has ever had something in it, or only one, with what it needs. */
async function facts(ctx: Ctx, only?: { id?: string; search?: string }): Promise<Facts[]> {
  const search = only?.search?.trim() ?? ''
  const digits = search.replace(/\D/g, '').replace(/^0/, '')
  const { rows } = await sql<Facts>`
    with m as (
      select thread_id,
        max(at) filter (where (direction = 'in' and channel <> 'call') or status = 'missed') as last_incoming_at,
        max(at) filter (where direction = 'out' and status not in ('skipped', 'failed', 'expired') and sent_by is not null
          or channel = 'call' and status in ('answered', 'ended')) as last_outgoing_at,
        max(at) filter (where channel = 'call' and status = 'missed') as last_missed_at
      from inbox.message where branch_id = ${ctx.branch} group by thread_id
    )
    select t.id, t.phone, t.name, t.guest_id, t.assignee_id, t.assignee_name, t.done_at, t.snoozed_until, t.snoozed_at,
      t.needs_person_at, m.last_incoming_at, m.last_outgoing_at, m.last_missed_at,
      (select count(*)::int from inbox.message u where u.thread_id = t.id
        and ((u.direction = 'in' and u.channel <> 'call') or u.status = 'missed')
        and u.at > greatest(coalesce(t.read_at, '-infinity'), coalesce(t.done_at, '-infinity'))) as unread,
      l.body as last_body, l.channel as last_channel, l.direction as last_direction, l.kind as last_kind, l.at as last_at
    from inbox.thread t
    left join m on m.thread_id = t.id
    left join lateral (select body, channel, direction, kind, at from inbox.message x where x.thread_id = t.id
      order by x.at desc, x.created_at desc, x.id desc limit 1) l on true
    where t.branch_id = ${ctx.branch}
      ${only?.id ? sql`and t.id = ${only.id}` : sql``}
      ${search ? sql`and (t.name ilike ${`%${search.replace(/[\\%_]/g, '\\$&')}%`} ${digits.length >= 3 ? sql`or t.phone like ${`%${digits}%`}` : sql``})` : sql``}
    order by l.at desc nulls last, t.created_at desc
    limit 500`.execute(ctx.tx)
  return rows.map((r) => ({
    ...r,
    doneAt: iso(r.doneAt),
    snoozedUntil: iso(r.snoozedUntil),
    snoozedAt: iso(r.snoozedAt),
    needsPersonAt: iso(r.needsPersonAt),
    lastIncomingAt: iso(r.lastIncomingAt),
    lastOutgoingAt: iso(r.lastOutgoingAt),
    lastMissedAt: iso(r.lastMissedAt),
    lastAt: iso(r.lastAt),
  }))
}

function summary(f: Facts, now: Date): ThreadSummary {
  const done = isDone(f)
  return {
    id: f.id,
    phone: f.phone,
    name: f.name,
    guestId: f.guestId,
    unread: f.unread,
    missedCall: hasMissedCall(f.lastMissedAt, f),
    needsPerson:
      f.needsPersonAt !== null &&
      !done &&
      (f.lastOutgoingAt === null || Date.parse(f.needsPersonAt) >= Date.parse(f.lastOutgoingAt)),
    done,
    snoozedUntil: isSnoozed(f, now) ? f.snoozedUntil : null,
    assigneeId: f.assigneeId,
    assigneeName: f.assigneeName,
    lastAt: f.lastAt,
    lastText: f.lastKind === 'sign_in_code' ? '' : (f.lastBody ?? '').slice(0, 160),
    lastChannel: f.lastChannel as ThreadSummary['lastChannel'],
    lastDirection: f.lastDirection as ThreadSummary['lastDirection'],
  }
}

/** Something a person still has to look after. A confirmation the system sent by itself is not. */
const isOpen = (f: Facts, t: ThreadSummary) =>
  !t.done && t.snoozedUntil === null && (f.lastIncomingAt !== null || t.assigneeId !== null || t.needsPerson)

export async function listThreads(ctx: Ctx, input: { show: ThreadFilter; q?: string | undefined }) {
  const all = (await facts(ctx, input.q ? { search: input.q } : undefined)).map((f) => ({
    f,
    t: summary(f, ctx.now),
  }))
  const shown = {
    open: all.filter(({ f, t }) => isOpen(f, t)),
    missed: all.filter(({ t }) => t.missedCall),
    mine: all.filter(({ f, t }) => t.assigneeId === ctx.actor.id && isOpen(f, t)),
    snoozed: all.filter(({ t }) => t.snoozedUntil !== null),
    all,
  }
  // A search looks everywhere: the person is after somebody, not after a list.
  const items = (input.q ? all : shown[input.show]).map(({ t }) => t)
  return {
    items: items.slice(0, 100),
    open: shown.open.length,
    missed: shown.missed.length,
  }
}

export async function threadSummary(ctx: Ctx, id: string): Promise<ThreadSummary> {
  const [row] = await facts(ctx, { id })
  if (!row) throw notFound('Conversation')
  return summary(row, ctx.now)
}

export async function unreadCount(ctx: Ctx): Promise<number> {
  return (await facts(ctx)).filter((f) => f.unread > 0 && !isSnoozed(f, ctx.now)).length
}

export async function startThread(ctx: Ctx, input: { phone: string; name?: string | undefined }) {
  const id = await ensureThread(ctx, readPhone(input.phone), { name: input.name ?? null })
  await ctx.live('inbox', { id })
  return { id }
}

export async function markRead(ctx: Ctx, id: string): Promise<void> {
  const [row] = await facts(ctx, { id })
  if (!row) throw notFound('Conversation')
  if (row.unread === 0) return
  await ctx.tx
    .updateTable('inbox.thread')
    .set({ readAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .execute()
  await ctx.live('inbox', { id })
}

export async function colleagues(ctx: Ctx) {
  return (await listNames(ctx)).filter((p) => p.active).map(({ id, name, nameAr }) => ({ id, name, nameAr }))
}

export async function handleThread(
  ctx: Ctx,
  id: string,
  input:
    | { action: 'assign'; userId: string | null }
    | { action: 'done' }
    | { action: 'reopen' }
    | { action: 'snooze'; until: string },
): Promise<void> {
  await getThreadRow(ctx, id)
  const now = ctx.now.toISOString()
  const set = async (values: {
    assigneeId?: string | null
    assigneeName?: string | null
    doneAt?: string | null
    snoozedUntil?: string | null
    snoozedAt?: string | null
    readAt?: string
    needsPersonAt?: string | null
  }) => {
    await ctx.tx.updateTable('inbox.thread').set(values).where('id', '=', id).execute()
  }
  if (input.action === 'assign') {
    const person = input.userId ? (await colleagues(ctx)).find((p) => p.id === input.userId) : null
    if (input.userId && !person) throw notFound('Person')
    await set({ assigneeId: person?.id ?? null, assigneeName: person?.name ?? null })
  } else if (input.action === 'done') {
    await set({ doneAt: now, readAt: now, snoozedUntil: null, snoozedAt: null, needsPersonAt: null })
    await ctx.tx.deleteFrom('inbox.chat').where('id', '=', id).execute()
  } else if (input.action === 'reopen') {
    await set({ doneAt: null, snoozedUntil: null, snoozedAt: null })
  } else {
    if (Date.parse(input.until) <= ctx.now.getTime()) throw invalid('time_past', 'That time has passed')
    await set({ snoozedUntil: input.until, snoozedAt: now, doneAt: null, readAt: now })
  }
  await ctx.live('inbox', { id })
}

export async function addNote(ctx: Ctx, threadId: string, text: string): Promise<void> {
  await getThreadRow(ctx, threadId)
  await ctx.tx
    .insertInto('inbox.message')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      threadId,
      channel: 'note',
      direction: 'note',
      kind: 'note',
      body: text,
      at: ctx.now.toISOString(),
      status: 'noted',
      sentBy: ctx.actor.name,
    })
    .execute()
  await ctx.live('inbox', { id: threadId })
}
