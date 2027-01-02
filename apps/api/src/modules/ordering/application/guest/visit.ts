import { type GuestPlace, GuestSettings, type GuestVisit } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Selectable } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../../platform/context.ts'
import type { DB } from '../../../../platform/db-types.ts'
import { AppError, conflict } from '../../../../platform/errors.ts'
import { createSession, setSessionCookie } from '../../../../platform/session.ts'
import { visitsEndedAt } from '../../../floor/index.ts'
import { getBranch, getCompany } from '../../../identity/index.ts'
import { VISIT_HOURS } from '../../domain/guest.ts'
import { guestBrand, lookOf } from './brand.ts'
import { CHANNEL_OF } from './menu.ts'

export type Visit = Selectable<DB['ordering.guestVisit']>

/** What the session of a guest says about them. It travels with the request, also to a venue server. */
interface VisitData {
  branchId: string
  place: GuestPlace
  tableId: string | null
  areaId: string | null
  tableName: string | null
  /** The way back to the page, for returning from a payment. */
  path: string
  startedAt: string
  /** Who this is, when they came from a link sent to their own number. */
  guestId?: string | undefined
  /** At a kiosk: the paired tablet, which may have a card machine of its own. */
  deviceId?: string | undefined
}

export function visitData(ctx: Ctx): VisitData {
  const data = ctx.actor.data as Partial<VisitData>
  if (ctx.actor.kind !== 'guest' || !data.place || !data.startedAt) {
    throw new AppError(401, 'unauthenticated', 'Scan the code again')
  }
  return data as VisitData
}

export const GUEST_SETTINGS = 'ordering.guests'

export const guestSettings = (ctx: Ctx) => ctx.setting(GUEST_SETTINGS, GuestSettings, GuestSettings.parse({}))

const GUEST_PAUSE = 'ordering.guest_pause'
const GuestPause = z.object({ table: z.boolean(), kiosk: z.boolean() })

/** Table codes and the kiosk can be stopped for a while. The online shop has its own switch. */
export const guestPause = (ctx: Ctx) => ctx.setting(GUEST_PAUSE, GuestPause, { table: false, kiosk: false })

export async function pauseGuests(
  ctx: Ctx,
  place: 'table' | 'kiosk',
  paused: boolean,
): Promise<{ ok: true }> {
  await ctx.lock(`ordering.guest_pause:${ctx.branch}`)
  await ctx.saveSetting(GUEST_PAUSE, { ...(await guestPause(ctx)), [place]: paused }, ctx.branch)
  await ctx.audit(paused ? 'ordering.guests_paused' : 'ordering.guests_resumed', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { place },
  })
  await ctx.live('ordering')
  await ctx.live('ordering.calls')
  return { ok: true }
}

export const isPaused = async (ctx: Ctx, place: GuestPlace): Promise<boolean> =>
  place !== 'shop' && (await guestPause(ctx))[place]

/** What the guests of an area, the shop or a kiosk may do. */
export async function modeOf(ctx: Ctx, data: VisitData) {
  if (data.place !== 'table') return 'order' as const
  const settings = await guestSettings(ctx)
  return (data.areaId && settings.areaModes[data.areaId]) || settings.defaultMode
}

/** Four digits that change every business day, the same on the cloud and on a venue server. */
export async function todayCode(ctx: Ctx): Promise<string> {
  const branch = await getBranch(ctx)
  const day = businessDay(ctx.now, branch.closingHour)
  const hash = await ctx.keyedHash(`ordering.table_code:${ctx.branch}:${day}`)
  return String(Number.parseInt(hash.slice(0, 8), 16) % 10_000).padStart(4, '0')
}

/** A table's code was renewed since this phone scanned: a card somebody kept orders nothing more. */
async function assertCardStands(ctx: Ctx): Promise<void> {
  const { tableId, startedAt } = visitData(ctx)
  const ended = tableId ? await visitsEndedAt(ctx, tableId) : null
  if (ended && Date.parse(startedAt) < Date.parse(ended)) {
    throw new AppError(401, 'card_ended', 'Scan the code on your table again')
  }
}

const find = async (ctx: Ctx, lock: boolean) => {
  await assertCardStands(ctx)
  const query = ctx.tx.selectFrom('ordering.guestVisit').selectAll().where('id', '=', ctx.actor.id)
  return (lock ? query.forUpdate() : query).executeTakeFirst()
}

/** The visit if anything was written about it yet. */
export const peekVisit = (ctx: Ctx) => find(ctx, false)

/** The visit of this session, made on first use and locked, so that a phone's requests run one after another. */
export async function lockVisit(ctx: Ctx): Promise<Visit> {
  const data = visitData(ctx)
  const existing = await find(ctx, true)
  if (existing) return existing
  await ctx.tx
    .insertInto('ordering.guestVisit')
    .values({
      id: ctx.actor.id as string,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      place: data.place,
      tableId: data.tableId,
      guestId: data.guestId ?? null,
      startedAt: data.startedAt,
    })
    .onConflict((c) => c.doNothing())
    .execute()
  return (await find(ctx, true)) as Visit
}

export interface Standing {
  /** The bill was paid since the scan, so the code has to be scanned again. */
  over: boolean
  /** The order this phone orders onto, if there is one already. */
  orderId: string | null
  /** An order of the table or of this phone that is still open. */
  open: boolean
  /** How the visit's own order stands, as read on the way. Absent when the visit has none yet. */
  own?: { status: string; payBy: string | null } | undefined
}

/** Where a visit stands: which order it belongs to, and whether it has ended with the bill. */
export async function standing(ctx: Ctx, visit: Visit | undefined): Promise<Standing> {
  const data = visitData(ctx)
  let own: Standing['own']
  if (visit?.orderId) {
    const order = await ctx.tx
      .selectFrom('ordering.guestOrder')
      .select(['status', 'payBy'])
      .where('id', '=', visit.orderId)
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
    own = order
    // An online order or a kiosk order can be followed after it is paid. A table's visit ends with its bill.
    if (order && (order.status === 'open' || (order.status === 'closed' && data.place !== 'table'))) {
      return { over: false, orderId: visit.orderId, open: order.status === 'open', own }
    }
    if (order?.status === 'closed') return { over: true, orderId: visit.orderId, open: false, own }
  }
  if (!data.tableId) return { over: false, orderId: null, open: false, own }
  const rows = await ctx.tx
    .selectFrom('ordering.orderTable as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select(['o.id', 'o.status', 't.releasedAt'])
    .where('t.branchId', '=', ctx.branch)
    .where('t.tableId', '=', data.tableId)
    // A waiter practising on this table is none of the guest's business.
    .where('o.practice', '=', false)
    .where((eb) => eb.or([eb('t.releasedAt', 'is', null), eb('t.releasedAt', '>=', data.startedAt)]))
    .execute()
  // A party paid and left after this phone scanned: it was their phone, or it is a stale page.
  if (rows.some((r) => r.releasedAt !== null && r.status === 'closed')) {
    return { over: true, orderId: null, open: false, own }
  }
  const current = rows.find((r) => r.releasedAt === null)
  return { over: false, orderId: current?.id ?? null, open: current !== undefined, own }
}

/** What stands between this phone and ordering, if the owner switched an extra check on. */
export async function blockedBy(ctx: Ctx, visit: Visit | undefined, at: Standing) {
  if (visitData(ctx).place !== 'table') return null
  const { tableCheck } = await guestSettings(ctx)
  if (tableCheck === 'staff_opens' && !at.open) return 'staff_opens' as const
  if (tableCheck === 'daily_code' && !visit?.codeOk) return 'daily_code' as const
  return null
}

export function assertNotOver(at: Standing): void {
  if (at.over) throw conflict('visit_over', 'The bill was paid. Scan the code again to order more')
}

/** Starts a visit: a short session in a cookie of its own. */
export async function startVisit(
  ctx: Ctx,
  data: Omit<VisitData, 'startedAt' | 'branchId'>,
  http: { request: FastifyRequest; reply: FastifyReply },
): Promise<GuestVisit> {
  const branch = await getBranch(ctx)
  const company = await getCompany(ctx)
  const brand = await guestBrand(ctx, { channel: CHANNEL_OF[data.place] })
  const id = ctx.newId()
  const expiresAt = new Date(ctx.now.getTime() + VISIT_HOURS[data.place] * 3_600_000)
  const token = await createSession(ctx.tx, {
    id: ctx.newId(),
    companyId: ctx.companyId,
    kind: 'guest',
    subjectId: id,
    data: { ...data, branchId: ctx.branch, startedAt: ctx.now.toISOString() },
    expiresAt,
  })
  setSessionCookie(http.reply, 'guest', token, expiresAt, http.request.protocol === 'https')
  return {
    place: data.place,
    branchId: ctx.branch,
    name: brand?.name ?? company.name,
    nameAr: brand?.nameAr ?? null,
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    tableName: data.tableName,
    brand: lookOf(brand),
  }
}
