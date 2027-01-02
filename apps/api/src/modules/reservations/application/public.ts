import { timingSafeEqual } from 'node:crypto'
import {
  type BodyOf,
  type BookingVenue,
  CONSENT_WORDING,
  type GuestBooking,
  type QueryOf,
  type reservationsApi,
} from '@mubinflow/contracts'
import { addDays, normalisePhone } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { consumerNotice } from '../../../platform/consumer.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { bookingMoney, checkBookingPayments, payBookingDeposit, takesOnline } from '../../payments/index.ts'
import { instant, minutesOnDay, slotsOn } from '../domain/availability.ts'
import { type Row, termsOf } from '../infrastructure/mapping.ts'
import { availability, book, change, getRow, lockBook, setStatus } from './booking.ts'
import { today } from './floor.ts'
import { loadRules } from './rules.ts'

const MINUTE = 60_000
/** Upcoming bookings one phone number can hold in a branch through the page. */
const MAX_PER_PHONE = 3
/** Bookings one number can make in a day through the page, cancelled ones too: each one sends it messages. */
const MAX_MADE_PER_DAY = 6

const token = (row: { id: string; linkKey: string }) => `${row.id}.${row.linkKey}`

/** The address a confirmation message carries, for changing or cancelling. */
export async function manageLink(ctx: Ctx, id: string): Promise<string> {
  return `${ctx.services.guestUrl()}/book/manage/${token(await getRow(ctx, id))}`
}

/** The booking a guest's link stands for. A wrong link and a booking that is gone look the same. */
async function byLink(ctx: PublicCtx, given: string) {
  const [id = '', key = ''] = given.split('.')
  const row = z.uuid().safeParse(id).success
    ? await withSystem(ctx.services.db, (tx) =>
        tx
          .selectFrom('reservations.reservation')
          .select(['id', 'companyId', 'branchId', 'linkKey'])
          .where('id', '=', id)
          .executeTakeFirst(),
      )
    : undefined
  const [expected, actual] = [Buffer.from(row?.linkKey ?? ''), Buffer.from(key)]
  if (!row || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw notFound('Reservation')
  }
  return row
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

/** The address of this branch's booking page, or null when guests cannot book online. */
export async function bookingPagePath(ctx: Ctx): Promise<string | null> {
  return (await loadRules(ctx)).online ? `/book/${ctx.branch}` : null
}

export async function venue(ctx: PublicCtx, branchId: string): Promise<BookingVenue> {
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
      deposits: rules.deposits,
      minimumChargeFils: (await consumerNotice(c)).minimumChargeFils,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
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

export async function freeTimes(ctx: Ctx, date: string, party: number, ignore?: string) {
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
  const companyId = await companyOf(ctx, branchId)
  const ignore = query.token ? (await byLink(ctx, query.token)).id : undefined
  return inBranch(ctx, companyId, branchId, (c) => freeTimes(c, query.date, query.partySize, ignore))
}

/** Cancelling now would cost the fee, so the booking may no longer be moved or shrunk away from it. */
function feeIsDue(row: Row, now: Date): boolean {
  const hours = termsOf(row)?.lateCancelHours
  return (
    row.noShowFeeFils > 0 &&
    hours !== undefined &&
    now.getTime() > Date.parse(row.startsAt) - hours * 3_600_000
  )
}

async function guestView(ctx: Ctx, row: Row): Promise<GuestBooking> {
  const rules = await loadRules(ctx)
  const paid = (await bookingMoney(ctx, [row.id])).get(row.id) ?? 0
  return {
    branchId: row.branchId,
    at: row.startsAt,
    partySize: row.partySize,
    name: row.name,
    status: row.status as GuestBooking['status'],
    canChange:
      row.status === 'booked' && Date.parse(row.startsAt) - rules.noticeMinutes * MINUTE > ctx.now.getTime(),
    depositFils: row.depositFils,
    depositPaidFils: paid,
    canPay: row.status === 'booked' && paid < row.depositFils && (await takesOnline(ctx)),
    noShowFeeFils: row.noShowFeeFils,
    canMove: !feeIsDue(row, ctx.now),
    lateCancelHours: row.noShowFeeFils > 0 ? (termsOf(row)?.lateCancelHours ?? null) : null,
  }
}

/** Refuses a time the page did not offer, whatever the request says. */
export async function mustBeOffered(ctx: Ctx, date: string, time: string, party: number, ignore?: string) {
  const offered = await freeTimes(ctx, date, party, ignore)
  if (!offered.some((s) => s.time === time)) {
    throw conflict('no_table_free', 'No table is free for this party at this time')
  }
}

/** A few upcoming bookings for one number, and a few made in a day: each one sends it messages. */
export async function limitPerPhone(ctx: Ctx, phone: string, source: 'web' | 'partner'): Promise<void> {
  const dayAgo = new Date(ctx.now.getTime() - 86_400_000).toISOString()
  const { upcoming, today } = await ctx.tx
    .selectFrom('reservations.reservation')
    .select([
      sql<number>`count(*) filter (where status = 'booked' and starts_at > ${ctx.now.toISOString()})`.as(
        'upcoming',
      ),
      sql<number>`count(*) filter (where source = ${source} and created_at > ${dayAgo})`.as('today'),
    ])
    .where('branchId', '=', ctx.branch)
    .where('phone', '=', phone)
    .executeTakeFirstOrThrow()
  if (Number(upcoming) >= MAX_PER_PHONE || Number(today) >= MAX_MADE_PER_DAY) {
    throw invalid('online_closed', 'We cannot take this booking online. Please call us')
  }
}

export async function onlineBook(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineBook>,
) {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    const { requestKey, healthConsent, ...details } = input
    if (details.allergies.length > 0 && !healthConsent) {
      throw invalid('health_consent_needed', 'Agree that your allergies may be kept, or take them out')
    }
    const before = await c.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('branchId', '=', branchId)
      .where('requestKey', '=', requestKey)
      .executeTakeFirst()
    if (before) return { token: token(before), booking: await guestView(c, before) }

    await mustBeOffered(c, input.date, input.time, input.partySize)
    // One number however it is written, or "+971 50..." and "050..." would each have a limit of their own.
    const phone = normalisePhone(input.phone) ?? input.phone
    await limitPerPhone(c, phone, 'web')
    const made = await book(
      c,
      { ...details, phone, source: 'web', highChairs: 0, seating: 'any', smoking: false },
      { requestKey },
    )
    if (details.allergies.length > 0) {
      await c.audit('reservations.health_consent', {
        entity: 'reservation',
        entityId: made.id,
        details: { wording: CONSENT_WORDING.allergy[details.language] },
      })
    }
    const row = await getRow(c, made.id)
    return { token: token(row), booking: await guestView(c, row) }
  })
}

/** Runs work on the booking a private link stands for. */
async function onMine<T>(ctx: PublicCtx, link: string, work: (c: Ctx, row: Row) => Promise<T>): Promise<T> {
  const { id, companyId, branchId } = await byLink(ctx, link)
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    return work(c, await getRow(c, id))
  })
}

export async function myBooking(ctx: PublicCtx, token: string) {
  return onMine(ctx, token, async (c, row) => {
    // A guest coming back from the payment page: hear about it before answering.
    await checkBookingPayments(c, row.id)
    return guestView(c, row)
  })
}

export async function myDeposit(ctx: PublicCtx, link: string) {
  return onMine(ctx, link, async (c, row) => {
    if (row.status !== 'booked') throw conflict('reservation_over', 'This reservation is over')
    return payBookingDeposit(c, {
      reservationId: row.id,
      amountFils: row.depositFils,
      returnPath: `/book/manage/${link}`,
      language: row.language as 'en' | 'ar',
    })
  })
}

export async function mustBeChangeable(ctx: Ctx, row: Row) {
  if (!(await guestView(ctx, row)).canChange) {
    throw conflict('too_late_online', 'This booking can no longer be changed here. Please call us')
  }
}

/** A guest's own move of their booking: only to a time that is offered, and not once a fee would be due. */
export async function moveByGuest(
  ctx: Ctx,
  row: Row,
  input: { date: string; time: string; partySize: number },
): Promise<void> {
  await mustBeChangeable(ctx, row)
  const rules = await loadRules(ctx)
  const sameTime =
    row.businessDay === input.date &&
    Date.parse(row.startsAt) === instant(input.date, minutesOnDay(rules, input.date, input.time)) &&
    slotsOn(rules, input.date).some((s) => s.time === input.time)
  if (sameTime && row.partySize === input.partySize) return
  if (feeIsDue(row, ctx.now)) {
    throw conflict('too_late_online', 'This booking can no longer be changed here. Please call us')
  }
  await mustBeOffered(ctx, input.date, input.time, input.partySize, row.id)
  await change(ctx, row.id, input)
}

export async function myChange(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof reservationsApi.myChange>,
) {
  return onMine(ctx, token, async (c, row) => {
    await moveByGuest(c, row, input)
    return guestView(c, await getRow(c, row.id))
  })
}

export async function myCancel(ctx: PublicCtx, token: string) {
  return onMine(ctx, token, async (c, row) => {
    if (row.status !== 'cancelled') {
      await mustBeChangeable(c, row)
      await setStatus(c, row.id, { action: 'cancel' })
    }
    return guestView(c, await getRow(c, row.id))
  })
}
