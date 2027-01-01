import { createHmac, timingSafeEqual } from 'node:crypto'
import type { BodyOf, BookingVenue, GuestBooking, QueryOf, reservationsApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { AppError, conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { instant, minutesOnDay, slotsOn } from '../domain/availability.ts'
import type { Row } from '../infrastructure/mapping.ts'
import { availability, book, change, getRow, lockBook, setStatus } from './booking.ts'
import { today } from './floor.ts'
import { loadRules } from './rules.ts'

const MINUTE = 60_000
/** Upcoming bookings one phone number can hold in a branch through the page. */
const MAX_PER_PHONE = 3
const LIMITS = { look: { max: 200, minutes: 5 }, write: { max: 12, minutes: 60 } }

/** Counted outside the request's own transaction, so a refused request still counts. */
export async function limit(ctx: PublicCtx, kind: keyof typeof LIMITS) {
  const { max, minutes } = LIMITS[kind]
  const { db } = ctx.services
  const subject = `${kind}:${ctx.request.ip}`
  const since = new Date(ctx.now.getTime() - minutes * MINUTE).toISOString()
  await db
    .deleteFrom('reservations.publicAttempt')
    .where('subject', '=', subject)
    .where('at', '<=', since)
    .execute()
  const { count } = await db
    .selectFrom('reservations.publicAttempt')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('subject', '=', subject)
    .executeTakeFirstOrThrow()
  if (count >= max) throw new AppError(429, 'too_many_requests', 'Too many requests. Wait a while.')
  await db.insertInto('reservations.publicAttempt').values({ subject, at: ctx.now.toISOString() }).execute()
}

const signature = (ctx: { services: PublicCtx['services'] }, id: string) =>
  createHmac('sha256', ctx.services.config.secretKey)
    .update(`reservation:${id}`)
    .digest('base64url')
    .slice(0, 32)

/** The secret in a guest's link to their own booking. Only this server can make one. */
export const manageToken = (ctx: { services: PublicCtx['services'] }, id: string) =>
  `${id}.${signature(ctx, id)}`

/** The address a confirmation message carries, for changing or cancelling. */
export const manageLink = (ctx: Ctx, id: string) =>
  `${ctx.services.config.publicUrl}/book/manage/${manageToken(ctx, id)}`

function idFrom(ctx: PublicCtx, token: string): string {
  const [id = '', given = ''] = token.split('.')
  const expected = Buffer.from(signature(ctx, id))
  const actual = Buffer.from(given)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw notFound('Reservation')
  return id
}

const GUEST = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Online booking' }

function inBranch<T>(ctx: PublicCtx, companyId: string, branchId: string, work: (c: Ctx) => Promise<T>) {
  return runAs(ctx.services, { companyId, branchId, actor: GUEST }, work)
}

/** The company behind a booking page. A branch that never saved booking rules has no page. */
async function companyOf(ctx: PublicCtx, branchId: string): Promise<string> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('reservations.rules')
      .select('companyId')
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Booking page')
  return row.companyId
}

export async function venue(ctx: PublicCtx, branchId: string): Promise<BookingVenue> {
  await limit(ctx, 'look')
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    const rules = await loadRules(c)
    const branch = await getBranch(c)
    const [brand] = await listBrands(c)
    const first = await today(c)
    return {
      name: brand?.name ?? branch.name,
      nameAr: brand?.nameAr ?? null,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      address: branch.address,
      addressAr: branch.addressAr,
      phone: branch.phone,
      online: rules.online && branch.status === 'active',
      minParty: rules.onlineMinParty,
      maxParty: rules.onlineMaxParty,
      firstDate: first,
      lastDate: addDays(first, rules.maxDaysAhead),
    }
  })
}

/** What the page allows: the switch is on, the party is not too big or small, the date is within reach. */
async function onlineRules(ctx: Ctx, date: string, party: number) {
  const rules = await loadRules(ctx)
  if (!rules.online || (await getBranch(ctx)).status !== 'active') {
    throw invalid('online_closed', 'Online booking is not open. Please call us')
  }
  if (party < rules.onlineMinParty || party > rules.onlineMaxParty) {
    throw invalid('party_by_phone', 'For a party of this size, please call us')
  }
  const first = await today(ctx)
  if (date < first || date > addDays(first, rules.maxDaysAhead)) {
    throw invalid('date_not_open', 'This date cannot be booked online')
  }
  return rules
}

async function freeTimes(ctx: Ctx, date: string, party: number, ignore?: string) {
  const rules = await onlineRules(ctx, date, party)
  const earliest = ctx.now.getTime() + rules.noticeMinutes * MINUTE
  const slots = await availability(ctx, { date, partySize: party, ignore })
  return slots.filter((s) => s.free && Date.parse(s.at) >= earliest).map(({ time, at }) => ({ time, at }))
}

export async function onlineTimes(
  ctx: PublicCtx,
  branchId: string,
  query: QueryOf<typeof reservationsApi.onlineTimes>,
) {
  await limit(ctx, 'look')
  const companyId = await companyOf(ctx, branchId)
  const ignore = query.token ? idFrom(ctx, query.token) : undefined
  return inBranch(ctx, companyId, branchId, (c) => freeTimes(c, query.date, query.partySize, ignore))
}

async function guestView(ctx: Ctx, row: Row): Promise<GuestBooking> {
  const rules = await loadRules(ctx)
  return {
    branchId: row.branchId,
    at: row.startsAt,
    partySize: row.partySize,
    name: row.name,
    status: row.status as GuestBooking['status'],
    canChange:
      row.status === 'booked' && Date.parse(row.startsAt) - rules.noticeMinutes * MINUTE > ctx.now.getTime(),
    depositFils: row.depositFils,
    noShowFeeFils: row.noShowFeeFils,
  }
}

/** Refuses a time the page did not offer, whatever the request says. */
async function mustBeOffered(ctx: Ctx, date: string, time: string, party: number, ignore?: string) {
  const offered = await freeTimes(ctx, date, party, ignore)
  if (!offered.some((s) => s.time === time)) {
    throw conflict('no_table_free', 'No table is free for this party at this time')
  }
}

export async function onlineBook(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineBook>,
) {
  await limit(ctx, 'write')
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    const { requestKey, ...details } = input
    const before = await c.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('branchId', '=', branchId)
      .where('requestKey', '=', requestKey)
      .executeTakeFirst()
    if (before) return { token: manageToken(c, before.id), booking: await guestView(c, before) }

    await mustBeOffered(c, input.date, input.time, input.partySize)
    const { count } = await c.tx
      .selectFrom('reservations.reservation')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('branchId', '=', branchId)
      .where('phone', '=', input.phone)
      .where('status', '=', 'booked')
      .where('startsAt', '>', c.now.toISOString())
      .executeTakeFirstOrThrow()
    if (count >= MAX_PER_PHONE) {
      throw invalid('online_closed', 'We cannot take this booking online. Please call us')
    }
    const made = await book(
      c,
      { ...details, source: 'web', highChairs: 0, seating: 'any', smoking: false },
      { requestKey },
    )
    return { token: manageToken(c, made.id), booking: await guestView(c, await getRow(c, made.id)) }
  })
}

/** Runs work on the booking a private link stands for. */
async function onMine<T>(ctx: PublicCtx, token: string, work: (c: Ctx, row: Row) => Promise<T>): Promise<T> {
  const id = idFrom(ctx, token)
  const found = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('reservations.reservation')
      .select(['companyId', 'branchId'])
      .where('id', '=', id)
      .executeTakeFirst(),
  )
  if (!found) throw notFound('Reservation')
  return inBranch(ctx, found.companyId, found.branchId, async (c) => {
    await lockBook(c)
    return work(c, await getRow(c, id))
  })
}

export async function myBooking(ctx: PublicCtx, token: string) {
  await limit(ctx, 'look')
  return onMine(ctx, token, guestView)
}

async function mustBeChangeable(ctx: Ctx, row: Row) {
  if (!(await guestView(ctx, row)).canChange) {
    throw conflict('too_late_online', 'This booking can no longer be changed here. Please call us')
  }
}

export async function myChange(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof reservationsApi.myChange>,
) {
  await limit(ctx, 'write')
  return onMine(ctx, token, async (c, row) => {
    await mustBeChangeable(c, row)
    const rules = await loadRules(c)
    const sameTime =
      row.businessDay === input.date &&
      Date.parse(row.startsAt) === instant(input.date, minutesOnDay(rules, input.date, input.time)) &&
      slotsOn(rules, input.date).some((s) => s.time === input.time)
    if (!sameTime || row.partySize !== input.partySize) {
      await mustBeOffered(c, input.date, input.time, input.partySize, row.id)
      await change(c, row.id, input)
    }
    return guestView(c, await getRow(c, row.id))
  })
}

export async function myCancel(ctx: PublicCtx, token: string) {
  await limit(ctx, 'write')
  return onMine(ctx, token, async (c, row) => {
    if (row.status !== 'cancelled') {
      await mustBeChangeable(c, row)
      await setStatus(c, row.id, { action: 'cancel' })
    }
    return guestView(c, await getRow(c, row.id))
  })
}
