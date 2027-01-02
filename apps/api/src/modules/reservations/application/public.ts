import { timingSafeEqual } from 'node:crypto'
import {
  type BodyOf,
  type BookingRules,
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
import { walletLinks } from '../../../platform/wallet/index.ts'
import { getFloorPlan, guestPictures } from '../../floor/index.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { aheadMenu, aheadOrder } from '../../ordering/index.ts'
import {
  bookingDepositUse,
  bookingMoney,
  checkBookingPayments,
  payBookingDeposit,
  refundOfInvoice,
  takesOnline,
} from '../../payments/index.ts'
import { instant, minutesOnDay, slotsOn } from '../domain/availability.ts'
import { lateHours, type Row } from '../infrastructure/mapping.ts'
import { canOrderAhead, guestGetsBack, orderAheadView, retimeAhead, sendAhead } from './ahead.ts'
import { addToWaitlist, availability, book, change, getRow, lockBook, setStatus } from './booking.ts'
import { minutesFor, today } from './floor.ts'
import { offeredOccasions, tellOccasion } from './occasion.ts'
import { addressHash, assertMayBookUnproven, checkBookingCode, sendBookingCode } from './phone-proof.ts'
import {
  ageNeeded,
  guestPlan,
  holdTable,
  onlineDays,
  onlineOpen,
  pickTables,
  planAt,
  releaseHold,
} from './plan.ts'
import { onlineTerms } from './requests.ts'
import { loadRules } from './rules.ts'
import { fullTimes, want } from './wanted.ts'

const MINUTE = 60_000
/** More than this many parties waiting and a phone is told to speak to the host. */
const MOST_WAITING = 60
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

/** When tables are served, as the booking page offers it. Nothing where guests cannot book online. */
export async function bookingHours(
  ctx: Ctx,
): Promise<Pick<BookingRules, 'periods' | 'specialDays' | 'closedDates'>> {
  const { online, periods, specialDays, closedDates } = await loadRules(ctx)
  if (!online) return { periods: [], specialDays: [], closedDates: [] }
  const from = await today(ctx)
  return {
    periods,
    specialDays: specialDays.filter((d) => d.to >= from),
    closedDates: closedDates.filter((d) => d >= from),
  }
}

export async function venue(ctx: PublicCtx, branchId: string): Promise<BookingVenue> {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    const rules = await loadRules(c)
    const branch = await getBranch(c)
    const [brand] = await listBrands(c)
    const first = await today(c)
    return {
      extras: await bookingExtras(c, rules),
      pickTable: rules.pickTable,
      pricedByTable: rules.spend.length > 0,
      occasions: await offeredOccasions(c),
      prayerRoom: rules.prayerRoom,
      tellWhenFree: rules.online && rules.tellWhenFree,
      waitlist: await waitlistOpen(c),
      whatsapp: (normalisePhone(rules.whatsapp) ?? rules.whatsapp).replace(/\D/g, '') || null,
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
  const rules = await onlineOpen(ctx, party)
  const first = await today(ctx)
  if (date < first || date > addDays(first, rules.maxDaysAhead)) {
    throw invalid('date_not_open', 'This date cannot be booked online')
  }
  return rules
}

export async function freeTimes(ctx: Ctx, date: string, party: number, ignore?: string, holdKey?: string) {
  const rules = await onlineRules(ctx, date, party)
  const earliest = ctx.now.getTime() + rules.noticeMinutes * MINUTE
  const slots = await availability(ctx, { date, partySize: party, ignore, holdKey })
  return slots.filter((s) => s.free && Date.parse(s.at) >= earliest).map(({ time, at }) => ({ time, at }))
}

export async function onlineFull(
  ctx: PublicCtx,
  branchId: string,
  query: QueryOf<typeof reservationsApi.onlineFull>,
) {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, (c) => fullTimes(c, query.date, query.partySize))
}

export async function onlineWant(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineWant>,
) {
  const companyId = await companyOf(ctx, branchId)
  const phone = normalisePhone(input.phone) ?? input.phone
  return inBranch(ctx, companyId, branchId, (c) => want(c, { ...input, phone }))
}

export async function onlineCalendar(
  ctx: PublicCtx,
  branchId: string,
  query: QueryOf<typeof reservationsApi.onlineDays>,
) {
  const companyId = await companyOf(ctx, branchId)
  const ignore = query.token ? (await byLink(ctx, query.token)).id : undefined
  return inBranch(ctx, companyId, branchId, (c) => onlineDays(c, query.partySize, ignore))
}

export async function onlinePlan(
  ctx: PublicCtx,
  branchId: string,
  query: QueryOf<typeof reservationsApi.onlinePlan>,
) {
  const companyId = await companyOf(ctx, branchId)
  const ignore = query.token ? (await byLink(ctx, query.token)).id : undefined
  return inBranch(ctx, companyId, branchId, (c) => guestPlan(c, { ...query, ignore }))
}

export async function onlineHold(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineHold>,
) {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    return holdTable(c, input)
  })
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
  const hours = lateHours(row)
  return (
    row.noShowFeeFils > 0 &&
    hours !== undefined &&
    now.getTime() > Date.parse(row.startsAt) - hours * 3_600_000
  )
}

/** What a cancellation at this moment would do with the money: the fee only counts once it is due. */
function cancellation(row: Row, paid: number, now: Date) {
  const kept = feeIsDue(row, now) ? Math.min(row.noShowFeeFils, paid) : 0
  return { cancelKeptFils: kept, cancelBackFils: paid - kept }
}

/** What became of the money for food that will not be served. */
async function aheadRefundState(ctx: Ctx, row: Row): Promise<GuestBooking['refund']> {
  if (!row.aheadOrderId) return null
  // Cancelled a moment ago: the credit note is about to be made.
  if (row.aheadRefund === 'due') return { fils: Number(row.aheadFils), state: 'sending', sentAt: null }
  const { invoiceId } = await aheadOrder(ctx, row.aheadOrderId)
  return invoiceId ? refundOfInvoice(ctx, invoiceId) : null
}

/** The page may have stood open past the last free moment: then the guest is asked again with today's figures. */
async function stillAsShown(ctx: Ctx, row: Row, shown: NonNullable<BodyOf<typeof reservationsApi.myCancel>>) {
  if (row.status !== 'booked') return
  const paid = (await bookingMoney(ctx, [row.id])).get(row.id) ?? 0
  const now = cancellation(row, paid, ctx.now)
  const food = guestGetsBack(row, ctx.now) ? Number(row.aheadFils) : 0
  if (
    now.cancelKeptFils !== shown.keptFils ||
    now.cancelBackFils !== shown.backFils ||
    food !== shown.aheadBackFils
  ) {
    throw conflict('cancel_changed', 'What a cancellation gives back has changed. Please look again')
  }
}

async function guestView(ctx: Ctx, row: Row): Promise<GuestBooking> {
  const rules = await loadRules(ctx)
  const branch = await getBranch(ctx)
  const floor = await getFloorPlan(ctx)
  const mine = floor.tables.filter((t) => row.tableIds.includes(t.id))
  const about = new Set([row.branchId, ...mine.flatMap((t) => [t.id, t.areaId])])
  const over = row.status === 'cancelled' || row.status === 'no_show'
  const paid = (await bookingMoney(ctx, [row.id])).get(row.id) ?? 0
  return {
    branchId: row.branchId,
    at: row.startsAt,
    partySize: row.partySize,
    highChairs: row.highChairs,
    needs: row.needs as GuestBooking['needs'],
    name: row.name,
    status: row.status as GuestBooking['status'],
    canChange:
      row.status === 'booked' && Date.parse(row.startsAt) - rules.noticeMinutes * MINUTE > ctx.now.getTime(),
    depositFils: row.depositFils,
    depositPaidFils: paid,
    ...(await bookingDepositUse(ctx, row.id).then((use) => ({
      depositUsedFils: use.usedFils,
      depositBackFils: use.backFils,
    }))),
    confirmBy: row.status === 'booked' ? row.confirmBy : null,
    declined: row.declined,
    canPay: row.status === 'booked' && !row.confirmBy && paid < row.depositFils && (await takesOnline(ctx)),
    noShowFeeFils: row.noShowFeeFils,
    waitAhead: row.status === 'waiting' ? await waitingBefore(ctx, row) : null,
    waitMinutes: row.status === 'waiting' ? row.quotedMinutes : null,
    ...(row.status === 'booked'
      ? cancellation(row, paid, ctx.now)
      : { cancelKeptFils: 0, cancelBackFils: 0 }),
    canOrderAhead: row.aheadOrderId !== null || (await canOrderAhead(ctx, row)),
    aheadFils: Number(row.aheadFils),
    refund: await aheadRefundState(ctx, row),
    aheadBackFils: row.status === 'booked' && guestGetsBack(row, ctx.now) ? Number(row.aheadFils) : 0,
    allergies: row.allergies as GuestBooking['allergies'],
    canMove: !feeIsDue(row, ctx.now),
    lateCancelHours: row.noShowFeeFils > 0 ? (lateHours(row) ?? null) : null,
    durationMinutes: row.durationMinutes,
    tableNames: over ? [] : mine.map((t) => t.name),
    minSpendFils: Number(row.minSpendFils),
    payBy: row.status === 'booked' && paid < row.depositFils ? row.payBy : null,
    venueNote: row.venueNote,
    mapUrl: branch.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${branch.name}, ${branch.address}`)}`
      : null,
    pictures: (await guestPictures(ctx)).filter((p) => about.has(p.subjectId)),
  }
}

/** Refuses a time the page did not offer, whatever the request says. */
export async function mustBeOffered(
  ctx: Ctx,
  date: string,
  time: string,
  party: number,
  ignore?: string,
  holdKey?: string,
) {
  const offered = await freeTimes(ctx, date, party, ignore, holdKey)
  if (!offered.some((s) => s.time === time)) {
    throw conflict('no_table_free', 'No table is free for this party at this time')
  }
}

/** A few upcoming bookings for one number, and a few made in a day: each one sends it messages. */
export async function limitPerPhone(
  ctx: Ctx,
  phone: string,
  source: 'web' | 'partner',
  // Who shows the number is theirs is not held back by what somebody else typed it into.
  proven = false,
): Promise<void> {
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
    .$if(proven, (q) => q.where((eb) => eb.or([eb('source', '!=', source), eb('phoneProven', '=', true)])))
    .executeTakeFirstOrThrow()
  if (Number(upcoming) >= MAX_PER_PHONE || Number(today) >= MAX_MADE_PER_DAY) {
    throw invalid('online_closed', 'We cannot take this booking online. Please call us')
  }
}

/** The venue's chosen items that can be paid with a booking today. */
async function bookingExtras(ctx: Ctx, rules: BookingRules): Promise<BookingVenue['extras']> {
  if (!rules.online || !rules.orderAhead || rules.aheadExtras.length === 0) return []
  if (!(await takesOnline(ctx))) return []
  // Whether the table allows alcohol or shisha is decided once there is a table.
  const menu = await aheadMenu(ctx, { alcohol: rules.aheadAlcohol, shisha: rules.aheadShisha })
  return rules.aheadExtras.flatMap((id) => {
    const item = menu.items.find((i) => i.id === id)
    if (!item || item.soldOut || item.comboSteps.some((step) => step.max > 1)) return []
    const { name, nameAr, priceFils, allergens, needsId } = item
    return [{ id, name, nameAr, priceFils, allergens, needsId }]
  })
}

/** The queue is open while the venue takes parties today: from half an hour before the first arrival to the last. */
export async function waitlistOpen(ctx: Ctx): Promise<boolean> {
  const rules = await loadRules(ctx)
  if (!rules.online || !rules.waitlistOnline || (await getBranch(ctx)).status !== 'active') return false
  const now = ctx.now.getTime()
  const slots = slotsOn(rules, await today(ctx))
  const first = slots[0]
  const last = slots.at(-1)
  return !!first && !!last && now >= first.at - 30 * MINUTE && now <= last.at
}

export async function onlineWait(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineWait>,
) {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    const { requestKey, allergyConsent, ...details } = input
    if (details.allergies.length > 0 && !allergyConsent) {
      throw invalid('allergy_consent_needed', 'Agree that your allergies may be kept, or take them out')
    }
    const phone = normalisePhone(input.phone) ?? input.phone
    const day = await today(c)
    // Tapped twice, or scanned again at the door: the same place in the queue.
    const before = await c.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('branchId', '=', branchId)
      .where((eb) =>
        eb.or([
          eb('requestKey', '=', requestKey),
          eb.and([
            eb('phone', '=', phone),
            eb('businessDay', '=', day),
            eb('status', 'in', ['waiting', 'ready']),
          ]),
        ]),
      )
      .executeTakeFirst()
    if (before?.requestKey === requestKey)
      return { token: token(before), booking: await guestView(c, before) }
    // Asked first: a closed list says nothing about who is on it.
    if (!(await waitlistOpen(c))) {
      throw invalid('waitlist_closed', 'The waiting list is not open now. Please ask the host')
    }
    // Somebody else's place is never handed to whoever types their number.
    if (before) throw conflict('already_waiting', 'This number is on the list already. Ask the host')
    const { count } = await c.tx
      .selectFrom('reservations.reservation')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('branchId', '=', branchId)
      .where('businessDay', '=', day)
      .where('status', '=', 'waiting')
      .executeTakeFirstOrThrow()
    if (Number(count) >= MOST_WAITING) {
      throw conflict('waitlist_full', 'The waiting list is full. Please ask the host')
    }
    const made = await addToWaitlist(
      c,
      {
        ...details,
        phone,
        highChairs: 0,
        needs: [],
        seating: 'any',
        smoking: false,
        marketingConsent: false,
      },
      { proven: false, madeFrom: await addressHash(c, ctx.request.ip) },
    )
    await c.tx.updateTable('reservations.reservation').set({ requestKey }).where('id', '=', made.id).execute()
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

/** How many parties of today wait before this one. */
async function waitingBefore(ctx: Ctx, row: Row): Promise<number> {
  const { count } = await ctx.tx
    .selectFrom('reservations.reservation')
    .select((eb) => eb.fn.countAll<string>().as('count'))
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', row.businessDay)
    .where('status', '=', 'waiting')
    .where((eb) =>
      eb.or([
        eb('createdAt', '<', row.createdAt),
        eb.and([eb('createdAt', '=', row.createdAt), eb('id', '<', row.id)]),
      ]),
    )
    .executeTakeFirstOrThrow()
  return Number(count)
}

export async function onlinePhoneCode(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlinePhoneCode>,
) {
  const companyId = await companyOf(ctx, branchId)
  return inBranch(ctx, companyId, branchId, (c) => sendBookingCode(c, input))
}

export async function onlineBook(
  ctx: PublicCtx,
  branchId: string,
  input: BodyOf<typeof reservationsApi.onlineBook>,
) {
  const companyId = await companyOf(ctx, branchId)
  const { phoneCode } = input
  // In a transaction of its own: a wrong code stays counted when the booking is refused for it.
  const proven = phoneCode
    ? await inBranch(ctx, companyId, branchId, (c) => checkBookingCode(c, input.phone, phoneCode))
    : false
  if (phoneCode && !proven) throw invalid('phone_code_wrong', 'This code is not right. Ask for a new one')
  return inBranch(ctx, companyId, branchId, async (c) => {
    await lockBook(c)
    const {
      requestKey,
      tableId,
      holdKey,
      confirmedAge,
      email,
      allergyConsent,
      phoneCode: _code,
      ...details
    } = input
    if (details.allergies.length > 0 && !allergyConsent) {
      throw invalid('allergy_consent_needed', 'Agree that your allergies may be kept, or take them out')
    }
    const before = await c.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('branchId', '=', branchId)
      .where('requestKey', '=', requestKey)
      .executeTakeFirst()
    if (before) return { token: token(before), booking: await guestView(c, before) }

    await mustBeOffered(c, input.date, input.time, input.partySize, undefined, holdKey)
    const picked = tableId ? await pickTables(c, { ...input, tableId }) : null
    const rules = await loadRules(c)
    ageNeeded(picked ? picked.table.ageAsk : (await planAt(c, { ...input })).door, confirmedAge)
    // One number however it is written, or "+971 50..." and "050..." would each have a limit of their own.
    const phone = normalisePhone(input.phone) ?? input.phone
    await limitPerPhone(c, phone, 'web', proven)
    const madeFrom = await addressHash(c, ctx.request.ip)
    if (!proven) await assertMayBookUnproven(c, rules, input.date, madeFrom)
    const terms = await onlineTerms(
      c,
      instant(input.date, await minutesFor(c, rules, input.date, input.time)),
    )
    const made = await book(
      c,
      {
        ...details,
        phone,
        source: 'web',
        seating: 'any',
        smoking: false,
        ...(picked ? { tableIds: picked.tableIds } : {}),
      },
      {
        requestKey,
        holdKey,
        chosenByGuest: picked !== null,
        ageConfirmed: confirmedAge,
        payWithinMinutes: rules.holdMinutes,
        email,
        phone: { proven, madeFrom },
        ...terms,
      },
    )
    if (details.allergies.length > 0) {
      await c.audit('reservations.health_consent', {
        entity: 'reservation',
        entityId: made.id,
        details: { wording: CONSENT_WORDING.allergy[details.language] },
      })
    }
    await releaseHold(c, holdKey)
    const row = await getRow(c, made.id)
    await tellOccasion(c, row)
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

export async function myWallet(ctx: PublicCtx, link: string) {
  const booking = await onMine(ctx, link, async (c, row) => {
    const view = await guestView(c, row)
    if (view.status !== 'booked') throw conflict('reservation_over', 'This reservation is over')
    return { ...view, id: row.id, language: row.language as 'en' | 'ar' }
  })
  const where = await venue(ctx, booking.branchId)
  const ar = booking.language === 'ar'
  const date = new Intl.DateTimeFormat(ar ? 'ar-AE-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dubai',
  }).format(new Date(booking.at))
  return walletLinks(
    ctx.services,
    {
      kind: 'booking',
      serial: booking.id,
      venue: ar ? (where.nameAr ?? where.name) : where.name,
      title: ar ? 'حجز طاولة' : 'Table booking',
      language: booking.language,
      color: where.brand.color,
      fields: [
        { key: 'when', label: ar ? 'الموعد' : 'When', value: date },
        { key: 'people', label: ar ? 'الضيوف' : 'Guests', value: String(booking.partySize) },
        { key: 'name', label: ar ? 'الاسم' : 'Name', value: booking.name },
      ],
    },
    ctx.now,
  )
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
  input: {
    date: string
    time: string
    partySize: number
    tableId?: string | undefined
    confirmedAge?: number | undefined
  },
): Promise<void> {
  await mustBeChangeable(ctx, row)
  const rules = await loadRules(ctx)
  const sameTime =
    row.businessDay === input.date &&
    Date.parse(row.startsAt) === instant(input.date, minutesOnDay(rules, input.date, input.time)) &&
    slotsOn(rules, input.date).some((s) => s.time === input.time)
  const samePick = !input.tableId || row.tableIds.includes(input.tableId)
  if (sameTime && row.partySize === input.partySize && samePick) return
  if (feeIsDue(row, ctx.now)) {
    throw conflict('too_late_online', 'This booking can no longer be changed here. Please call us')
  }
  await mustBeOffered(ctx, input.date, input.time, input.partySize, row.id)
  const { tableId, confirmedAge, ...when } = input
  if (!tableId) {
    await change(ctx, row.id, when, { byGuest: true })
  } else {
    const picked = await pickTables(ctx, { ...input, tableId, ignore: row.id })
    ageNeeded(picked.table.ageAsk, Math.max(confirmedAge ?? 0, row.ageConfirmed ?? 0))
    await change(ctx, row.id, { ...when, tableIds: picked.tableIds }, { chosenByGuest: true, byGuest: true })
  }
  await payForMove(ctx, row, rules.holdMinutes)
}

const kept = (row: Row) => ({
  businessDay: row.businessDay,
  startsAt: row.startsAt,
  durationMinutes: row.durationMinutes,
  partySize: row.partySize,
  tableIds: row.tableIds,
  depositFils: Number(row.depositFils),
  noShowFeeFils: Number(row.noShowFeeFils),
  minSpendFils: Number(row.minSpendFils),
  depositTerms: row.depositTerms,
  spendTerms: row.spendTerms,
})

/** A move that asks for more in advance keeps the table only while it is paid, as a new booking does. */
async function payForMove(ctx: Ctx, before: Row, holdMinutes: number): Promise<void> {
  const after = await getRow(ctx, before.id)
  const paid = (await bookingMoney(ctx, [after.id])).get(after.id) ?? 0
  const owed = paid < Number(after.depositFils)
  // Nothing is left to pay: no deadline may take the table away.
  let payBy: string | null = owed ? after.payBy : null
  const asksMore = Number(after.depositFils) > Number(before.depositFils)
  if (owed && !payBy && asksMore && after.spendTerms && (await takesOnline(ctx))) {
    payBy = new Date(ctx.now.getTime() + holdMinutes * 60_000).toISOString()
  }
  // Somebody who has paid something keeps it: should this raise lapse, they get back the booking they had.
  const beforeRaise =
    payBy && (paid > 0 || Number(after.aheadFils) > 0) ? (before.beforeRaise ?? kept(before)) : null
  if (payBy === after.payBy && !beforeRaise === !after.beforeRaise) return
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ payBy, beforeRaise: beforeRaise ? JSON.stringify(beforeRaise) : null })
    .where('id', '=', after.id)
    .execute()
  await ctx.live('reservations', { id: after.id })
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

const STILL_COMING = ['booked', 'arrived', 'seated']

/**
 * An allergy can be put right for as long as the party is expected or here, however close the time is: it is a matter
 * of safety, not of the booking's terms. The staff hear of it at once.
 */
export async function myAllergies(
  ctx: PublicCtx,
  token: string,
  input: BodyOf<typeof reservationsApi.myAllergies>,
) {
  return onMine(ctx, token, async (c, row) => {
    if (!STILL_COMING.includes(row.status)) throw conflict('reservation_over', 'This reservation is over')
    const allergies = [...new Set(input.allergies)]
    if (allergies.length > 0 && !input.allergyConsent) {
      throw invalid('allergy_consent_needed', 'Agree that your allergies may be kept, or take them out')
    }
    if ([...allergies].sort().join() !== [...row.allergies].sort().join()) {
      await change(c, row.id, { allergies }, { byGuest: true })
      await c.notify({
        kind: 'reservations.allergy_changed',
        severity: 'warning',
        permission: 'reservations.manage',
        params: { name: row.name, at: row.startsAt },
        link: `/host?date=${row.businessDay}`,
        dedupeKey: `reservations.allergy:${row.id}:${c.now.getTime()}`,
      })
    }
    return guestView(c, await getRow(c, row.id))
  })
}

export async function myOrderAhead(ctx: PublicCtx, link: string) {
  return onMine(ctx, link, (c, row) => orderAheadView(c, row))
}

export async function myOrderSend(
  ctx: PublicCtx,
  link: string,
  input: BodyOf<typeof reservationsApi.myOrderSend>,
) {
  return onMine(ctx, link, (c, row) => sendAhead(c, row, input, `/book/manage/${link}`))
}

export async function myOrderTime(
  ctx: PublicCtx,
  link: string,
  input: BodyOf<typeof reservationsApi.myOrderTime>,
) {
  return onMine(ctx, link, async (c, row) => {
    await retimeAhead(c, row, input)
    return orderAheadView(c, await getRow(c, row.id))
  })
}

export async function myCancel(
  ctx: PublicCtx,
  token: string,
  shown?: BodyOf<typeof reservationsApi.myCancel>,
) {
  return onMine(ctx, token, async (c, row) => {
    if (row.status !== 'cancelled') {
      // Leaving the queue is always free.
      if (row.status !== 'waiting' && row.status !== 'ready') await mustBeChangeable(c, row)
      if (shown?.keptFils !== undefined) await stillAsShown(c, row, shown)
      await setStatus(c, row.id, { action: 'cancel' })
    }
    return guestView(c, await getRow(c, row.id))
  })
}
