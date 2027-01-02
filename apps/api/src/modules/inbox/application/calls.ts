import type { Call } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { type CallEvent, PHONE_LINES } from '../infrastructure/phone-lines.ts'
import { stableId } from '../infrastructure/stable.ts'
import { callerOf } from './caller.ts'
import { inboxSettings } from './settings.ts'
import { ensureThread, readPhone } from './threads.ts'

type CallStatus = 'ringing' | 'answered' | 'missed' | 'ended'

/** How long a call stays on the screens of people who have not closed it. */
const ON_SCREEN_MS = 3 * 60_000

/** A call only moves forward, whatever order the reports come in. One that ends without an answer was missed. */
export function nextCallStatus(current: CallStatus, reported: CallStatus): CallStatus {
  if (current === 'ringing') return reported === 'ended' ? 'missed' : reported
  if (current === 'answered') return reported === 'ended' ? 'ended' : 'answered'
  return current
}

async function tellOfMissed(ctx: Ctx, threadId: string, callId: string) {
  const thread = await ctx.tx
    .selectFrom('inbox.thread')
    .select(['name', 'phone'])
    .where('id', '=', threadId)
    .executeTakeFirstOrThrow()
  await ctx.notify({
    kind: 'inbox.missed_call',
    severity: 'warning',
    permission: 'inbox.reply',
    // Without a name the number itself, kept left to right inside Arabic text.
    params: { who: thread.name ?? `\u2066${thread.phone}\u2069` },
    link: `/inbox?thread=${threadId}`,
    dedupeKey: `inbox.missed:${callId}`,
  })
}

async function announceCall(ctx: Ctx, threadId: string, callId: string) {
  await ctx.live('inbox.calls', { id: callId })
  await ctx.live('inbox', { id: threadId })
}

/** What a phone system says about a call. The same report twice changes nothing. */
export async function recordCall(ctx: Ctx, lineId: string, event: CallEvent): Promise<string | null> {
  const phone = normalisePhone(event.number)
  // Calls between extensions inside the building are not from guests.
  if (!phone) return null
  const id = await stableId(ctx, 'inbox.call', lineId, event.ref)
  await ctx.lock(`inbox.call:${id}`)
  const before = await ctx.tx
    .selectFrom('inbox.message')
    .select(['threadId', 'status', 'durationSeconds', 'recordingUrl'])
    .where('id', '=', id)
    .executeTakeFirst()
  const keep = (await inboxSettings(ctx)).keepRecordings
  const recording = keep ? (event.recordingUrl ?? null) : null
  const at = new Date(Math.min(event.at.getTime(), ctx.now.getTime()))
  if (!before) {
    const threadId = await ensureThread(ctx, phone)
    await ctx.tx
      .insertInto('inbox.message')
      .values({
        id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        threadId,
        channel: 'call',
        direction: 'in',
        kind: 'call',
        at: at.toISOString(),
        status: event.state,
        lineId,
        callRef: event.ref,
        durationSeconds: event.durationSeconds ?? null,
        recordingUrl: recording,
      })
      .onConflict((c) => c.doNothing())
      .execute()
    if (event.state === 'missed') await tellOfMissed(ctx, threadId, id)
    await announceCall(ctx, threadId, id)
    return id
  }
  const status = nextCallStatus(before.status as CallStatus, event.state)
  const duration = event.durationSeconds ?? before.durationSeconds
  if (
    status === before.status &&
    duration === before.durationSeconds &&
    (recording ?? before.recordingUrl) === before.recordingUrl
  ) {
    return id
  }
  await ctx.tx
    .updateTable('inbox.message')
    .set({
      status,
      durationSeconds: duration,
      recordingUrl: recording ?? before.recordingUrl,
      ...(status === 'ended' || status === 'missed' ? { endedAt: ctx.now.toISOString() } : {}),
    })
    .where('id', '=', id)
    .execute()
  if (status === 'missed' && before.status !== 'missed') await tellOfMissed(ctx, before.threadId, id)
  await announceCall(ctx, before.threadId, id)
  return id
}

/** A request from a phone system: checked against the line's secret, then every call in it is recorded. */
export async function phoneWebhook(
  services: Services,
  lineId: string,
  request: { headers: Record<string, unknown>; body: Buffer },
): Promise<void> {
  const line = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('inbox.phoneLine')
      .select(['companyId', 'branchId', 'system', 'sealedSecret', 'lastHeardAt'])
      .where('id', '=', lineId)
      .executeTakeFirst(),
  )
  if (!line) throw notFound('Phone system')
  const who = { companyId: line.companyId, branchId: line.branchId, actor: SYSTEM_ACTOR }
  await runAs(services, who, async (ctx) => {
    const [secret = ''] = await ctx.unseal([line.sealedSecret])
    const system = PHONE_LINES[line.system]
    if (!system.genuine(request, secret, ctx.now)) {
      throw new AppError(
        401,
        'bad_signature',
        'This request is not signed with the secret of this phone system',
      )
    }
    let body: unknown
    try {
      body = JSON.parse(request.body.toString('utf8'))
    } catch {
      throw new AppError(400, 'bad_request', 'The body is not JSON')
    }
    for (const event of system.read(body, ctx.now)) await recordCall(ctx, lineId, event)
    // Once a minute is enough to show that the system is connected.
    if (!line.lastHeardAt || ctx.now.getTime() - Date.parse(line.lastHeardAt) > 60_000) {
      await ctx.tx
        .updateTable('inbox.phoneLine')
        .set({ lastHeardAt: ctx.now.toISOString() })
        .where('id', '=', lineId)
        .execute()
    }
  })
}

export async function typedCall(ctx: Ctx, input: { phone: string; missed: boolean }) {
  const phone = readPhone(input.phone)
  const threadId = await ensureThread(ctx, phone)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('inbox.message')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      threadId,
      channel: 'call',
      direction: 'in',
      kind: 'call',
      at: ctx.now.toISOString(),
      status: input.missed ? 'missed' : 'answered',
      sentBy: ctx.actor.name,
    })
    .execute()
  await announceCall(ctx, threadId, id)
  return { id, threadId }
}

export async function setCall(ctx: Ctx, id: string, status: 'answered' | 'missed' | 'ended'): Promise<void> {
  const row = await ctx.tx
    .selectFrom('inbox.message')
    .select(['threadId', 'status'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('channel', '=', 'call')
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Call')
  const next = nextCallStatus(row.status as CallStatus, status)
  if (next === row.status) return
  await ctx.tx.updateTable('inbox.message').set({ status: next }).where('id', '=', id).execute()
  if (next === 'missed') await tellOfMissed(ctx, row.threadId, id)
  await announceCall(ctx, row.threadId, id)
}

/** Calls to put in front of people now. */
export async function ringingCalls(ctx: Ctx): Promise<Call[]> {
  const since = new Date(ctx.now.getTime() - ON_SCREEN_MS).toISOString()
  const { rows } = await sql<{
    id: string
    at: Date
    status: 'ringing' | 'answered'
    line: string | null
    threadId: string
    phone: string
    name: string | null
  }>`
    select m.id, m.at, m.status, l.name as line, t.id as thread_id, t.phone, t.name
    from inbox.message m
    join inbox.thread t on t.id = m.thread_id
    left join inbox.phone_line l on l.id = m.line_id
    where m.branch_id = ${ctx.branch} and m.channel = 'call' and m.status in ('ringing', 'answered') and m.at > ${since}
    order by m.at desc limit 5`.execute(ctx.tx)
  const calls: Call[] = []
  // Somebody who hangs up and rings again is one caller: the newest call is shown.
  const latest = rows.filter((row, i) => rows.findIndex((other) => other.threadId === row.threadId) === i)
  for (const row of latest) {
    calls.push({
      id: row.id,
      phone: row.phone,
      at: new Date(row.at).toISOString(),
      status: row.status,
      line: row.line,
      caller: await callerOf(ctx, { id: row.threadId, phone: row.phone, name: row.name }),
    })
  }
  return calls
}
