import type { BodyOf, privateRequestApi } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getFloorPlan } from '../../floor/index.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { referenceTaken } from '../../payments/index.ts'
import { saveEvent } from './catering.ts'
import { tradingDay } from './venue.ts'

/** Requests one phone may have waiting for an answer. */
const MOST_UNANSWERED = 3

export async function readPrivatePage(ctx: Ctx) {
  const row = await ctx.tx
    .selectFrom('segments.privatePage')
    .select('isOpen')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return { open: row?.isOpen ?? false, url: `${ctx.services.guestUrl()}/events/${ctx.branch}` }
}

export async function savePrivatePage(ctx: Ctx, input: { open: boolean }) {
  await ctx.tx
    .insertInto('segments.privatePage')
    .values({
      id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'segments.private_page')`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      isOpen: input.open,
    })
    .onConflict((c) => c.column('branchId').doUpdateSet({ isOpen: input.open }))
    .execute()
  await ctx.audit('segments.private_page_saved', { details: input })
  return { ok: true as const }
}

/** Runs in the branch of the address. A branch that never opened the page has none. */
async function atBranch<T>(ctx: PublicCtx, branchId: string, work: (inside: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('segments.privatePage')
      .select('companyId')
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Page')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Guest' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

const isOpen = async (c: Ctx) => (await readPrivatePage(c)).open && (await getBranch(c)).status === 'active'

export function privatePage(ctx: PublicCtx, branchId: string) {
  return atBranch(ctx, branchId, async (c) => {
    const branch = await getBranch(c)
    const company = await getCompany(c)
    return {
      open: await isOpen(c),
      venue: `${company.name} · ${branch.name}`,
      venueAr: branch.nameAr ? `${company.name} · ${branch.nameAr}` : null,
      today: await tradingDay(c),
      rooms: (await getFloorPlan(c)).areas.map(({ id, name, nameAr }) => ({ id, name, nameAr })),
    }
  })
}

/** An enquiry for the events team, who answer it with a quotation like any other. */
export function askPrivate(ctx: PublicCtx, branchId: string, input: BodyOf<typeof privateRequestApi.ask>) {
  return atBranch(ctx, branchId, async (c) => {
    if (!(await isOpen(c))) throw conflict('requests_closed', 'Requests are not being taken now')
    const day = await tradingDay(c)
    if (input.day < day) throw invalid('date_passed', 'That day has passed')
    const phone = normalisePhone(input.phone) ?? input.phone
    await c.lock(`segments.private_request:${phone}`)
    const before = await c.tx
      .selectFrom('segments.event')
      .select(['id', 'day'])
      .where('branchId', '=', c.branch)
      .where('phone', '=', phone)
      .where('status', '=', 'inquiry')
      .execute()
    // Sent twice is asked once. What the team has since made of it is not the sender's to write over.
    const sent = await c.tx
      .selectFrom('segments.event')
      .select('id')
      .where('id', '=', input.requestKey)
      .executeTakeFirst()
    if (sent) return { ok: true as const }
    // The key becomes the event's id, and money is found by that: it may not be one already paid under.
    if (await referenceTaken(c, input.requestKey)) throw conflict('request_used', 'Send your request again')
    if (before.length >= MOST_UNANSWERED) {
      throw conflict('too_many_requests', 'We already have your requests and will call you')
    }
    const room = (await getFloorPlan(c)).areas.find((a) => a.id === input.areaId)
    await saveEvent(
      c,
      input.requestKey,
      {
        title: input.language === 'ar' ? `طلب من ${input.name}` : `Request from ${input.name}`,
        clientName: input.name,
        phone,
        email: input.email ?? null,
        day: input.day,
        startTime: input.startTime,
        // The room is held only once the team agrees to it.
        place: room ? room.name : input.language === 'ar' ? 'المكان كله' : 'The whole venue',
        guests: input.guests,
        note: input.note ?? null,
      },
      true,
    )
    await c.notify({
      kind: 'segments.private_request',
      permission: 'segments.catering',
      params: { name: input.name, guests: input.guests },
      link: `/private-events/${input.requestKey}`,
      dedupeKey: `segments.private_request:${input.requestKey}`,
    })
    return { ok: true as const }
  })
}

/** Whether guests can ask for a private event at this branch. */
export const privateEventsOffered = isOpen
