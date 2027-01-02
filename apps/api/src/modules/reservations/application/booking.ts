import { randomBytes } from 'node:crypto'
import type {
  BookInput,
  BookingRules,
  ChangeInput,
  GuestNeed,
  PartyInput,
  Reservation,
  Slot,
  StatusAction,
  WaitlistInput,
} from '@mubinflow/contracts'
import { addDays, normalisePhone, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import type { Updateable } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { ReservationsReservation } from '../../../platform/db-types.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { blockedGuests, guestByPhone } from '../../guests/index.ts'
import { nightOn } from '../../nightlife/index.ts'
import {
  assertNothingOrdered,
  closeNotSeated,
  moveAheadOrder,
  NOT_SEATED,
  practiceShift,
  tellAheadAllergies,
} from '../../ordering/index.ts'
import { takesOnline, undoBookingFee } from '../../payments/index.ts'
import {
  amountsDue,
  chooseTables,
  freeTables,
  instant,
  NO_WISH,
  paceAllows,
  periodsOn,
  ruleFor,
  slotsOn,
  stayMinutes,
  type TableSpec,
  type Wish,
  waitMinutes,
} from '../domain/availability.ts'
import { amountsOf } from '../domain/spend.ts'
import { nextStatus } from '../domain/status.ts'
import { type GuestDetails, linkGuest } from '../infrastructure/guests.ts'
import { lateHours, type Row, spendOf, termsOf, toEvent, toReservation } from '../infrastructure/mapping.ts'
import { endAhead, returnGivenUpFood } from './ahead.ts'
import { NOT_PAID } from './expiry.ts'
import { type Holding, holdings, minutesFor, tables, today } from './floor.ts'
import { loadRules } from './rules.ts'
import { dueAfter, dueColumns, keepMinimum, price } from './terms.ts'

const MINUTE = 60_000
type Changes = Updateable<ReservationsReservation>

const newLinkKey = () => randomBytes(18).toString('base64url')

/** One change to the bookings of a branch at a time, so two people cannot both take the last table. */
export const lockBook = (ctx: Ctx) => ctx.lock(`reservations:${ctx.branch}`)

export async function getRow(ctx: Ctx, id: string): Promise<Row> {
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Reservation')
  return row
}

async function update(ctx: Ctx, id: string, values: Changes): Promise<Row> {
  return ctx.tx
    .updateTable('reservations.reservation')
    .set(values)
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
}

const changed = (ctx: Ctx, id: string) => ctx.live('reservations', { id })
/** The time on the clock in the UAE of a moment. */
const clockOf = (ms: number) => new Date(ms + UAE_OFFSET_MINUTES * MINUTE).toISOString().slice(11, 16)

// ---------------------------------------------------------------- availability

export interface AvailabilityQuery {
  date: string
  partySize: number
  seating?: Wish['seating']
  smoking?: boolean
  /** A booking being moved does not stand in its own way. */
  ignore?: string | undefined
  /** Nor does the asker's own hold. */
  holdKey?: string | undefined
}

/** Every time of the day's sittings, and whether a party of this size fits then. */
export async function availability(ctx: Ctx, query: AvailabilityQuery): Promise<Slot[]> {
  const rules = await loadRules(ctx)
  const slots = slotsOn(rules, query.date)
  const first = slots[0]
  const last = slots.at(-1)
  if (!first || !last) return []
  const taken = (await nightOn(ctx, query.date))?.taken
  const all = (await tables(ctx)).filter((t) => !taken?.has(t.id))
  const busy = await holdings(ctx, first.at, last.at + 12 * 60 * MINUTE, query.ignore, query.holdKey)
  const wish = { seating: query.seating ?? 'any', smoking: query.smoking ?? false }
  return slots.map((slot) => {
    const end = slot.at + stayMinutes(rules, query.partySize, slot.period) * MINUTE
    const free =
      slot.at > ctx.now.getTime() &&
      paceAllows(rules.coversPerQuarterHour, arrivals(busy), slot.at, query.partySize) &&
      chooseTables(all, busy, slot.at, end, query.partySize, wish) !== null
    return {
      time: slot.time,
      at: new Date(slot.at).toISOString(),
      period: slot.period.name,
      periodAr: slot.period.nameAr || slot.period.name,
      free,
    }
  })
}

const arrivals = (busy: readonly Holding[]) =>
  busy.filter((b) => b.reservationId).map((b) => ({ at: b.start, party: b.party }))

interface Want {
  start: number
  minutes: number
  party: number
  wish: Wish
  /** Tables the person picked. */
  tableIds?: string[] | undefined
  /** Tables to keep if they still work. */
  keep?: string[] | undefined
  /** How long the kept tables must be free for, when less than the whole stay. */
  keepMinutes?: number
  ignore?: string | undefined
  /** The asker's own hold of a table. */
  holdKey?: string | undefined
  pace: BookingRules['coversPerQuarterHour']
  force: boolean
  /** Tables the night's own list has given away. Staff may still name one. */
  without?: ReadonlySet<string> | undefined
}

/** Finds the tables for a time, or explains why it cannot be booked. */
async function place(ctx: Ctx, want: Want): Promise<string[]> {
  const all = (await tables(ctx)).filter((t) => !want.without?.has(t.id) || want.tableIds?.includes(t.id))
  const end = want.start + want.minutes * MINUTE
  const busy = await holdings(ctx, want.start, end, want.ignore, want.holdKey)
  if (!want.force && !paceAllows(want.pace, arrivals(busy), want.start, want.party)) {
    throw conflict('too_many_arrivals', 'Too many guests arrive at this time already')
  }
  if (want.tableIds?.length) {
    const chosen = pick(all, want.tableIds)
    if (!want.force) {
      const free = new Set(freeTables(all, busy, want.start, end).map((t) => t.id))
      if (chosen.some((t) => !free.has(t.id)))
        throw conflict('table_taken', 'This table is already taken then')
      if (chosen.reduce((sum, t) => sum + t.seats, 0) < want.party) {
        throw invalid('table_too_small', 'The party does not fit at this table')
      }
    }
    return chosen.map((t) => t.id)
  }
  if (want.keep?.length) {
    const until = want.start + (want.keepMinutes ?? want.minutes) * MINUTE
    const free = new Set(freeTables(all, busy, want.start, until).map((t) => t.id))
    const kept = all.filter((t) => want.keep?.includes(t.id) && free.has(t.id))
    if (kept.length === want.keep.length && kept.reduce((sum, t) => sum + t.seats, 0) >= want.party) {
      return want.keep
    }
  }
  const chosen = chooseTables(all, busy, want.start, end, want.party, want.wish)
  if (chosen) return chosen
  if (want.force) return []
  throw conflict('no_table_free', 'No table is free for this party at this time')
}

function pick(all: TableSpec[], ids: string[]): TableSpec[] {
  const chosen = [...new Set(ids)].map((id) => all.find((t) => t.id === id))
  if (chosen.some((t) => !t)) throw invalid('unknown_table', 'A table does not exist in this branch')
  return chosen as TableSpec[]
}

/** What is wished of the table of a booking, as it stands. */
const wishOf = (row: { seating: string; smoking: boolean; needs: string[] }): Wish => ({
  seating: row.seating as Wish['seating'],
  smoking: row.smoking,
  needs: row.needs as GuestNeed[],
})

/** A step-free table was asked for and none was left: somebody has to sort it before the party arrives. */
async function checkNeeds(ctx: Ctx, row: Row): Promise<void> {
  if (!row.needs.includes('step_free') || row.tableIds.length === 0) return
  const stepFree = new Set((await tables(ctx)).filter((t) => t.stepFree).map((t) => t.id))
  if (row.tableIds.every((id) => stepFree.has(id))) return
  await ctx.notify({
    kind: 'reservations.needs_table',
    severity: 'warning',
    permission: 'reservations.manage',
    params: { name: row.name, at: row.startsAt },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.needs_table:${row.id}:${row.startsAt}`,
  })
}

// ---------------------------------------------------------------- booking

export interface BookOptions {
  /** Book although tables, pace or a closed day say no. The caller has checked the permission. */
  force?: boolean
  requestKey?: string
  /** The booking site it came through, and its reference there. */
  channel?: { id: string; name: string; ref: string }
  /** The guest picked the table on the plan, and holds it under this key. */
  chosenByGuest?: boolean
  holdKey?: string | undefined
  ageConfirmed?: number | undefined
  email?: string | undefined
  /** Booked on the page: whether the number was shown to be the guest's, and the address it came from. */
  phone?: PhoneProof | undefined
  /** Taken while the venue's server was silent: see requests.ts. */
  confirmBy?: string | undefined
  blind?: boolean | undefined
  /** Booked on the page: what has to be paid must be paid before this many minutes are over. */
  payWithinMinutes?: number | undefined
}

export interface PhoneProof {
  proven: boolean
  madeFrom: string
}

/**
 * The profile a booking belongs to. A number nobody has shown to be theirs joins no profile: otherwise anybody could
 * put bookings and no-shows on a guest by typing their number. It joins once the party is here.
 */
const profileFor = (ctx: Ctx, details: GuestDetails, proof: PhoneProof | undefined) =>
  proof && !proof.proven ? null : linkGuest(ctx, details)

/**
 * The party is here. A number nobody has a profile for gets one. A number somebody else already holds stays off the
 * booking: its passes, credit and points would be offered at this table. Staff add the guest once they know them.
 */
async function newProfileFor(ctx: Ctx, row: Row): Promise<string | null> {
  const number = row.phone ? normalisePhone(row.phone) : null
  if (!number || (await guestByPhone(ctx, number))) return null
  return linkGuest(ctx, {
    name: row.name,
    phone: number,
    language: row.language as 'en' | 'ar',
    source: row.source,
  })
}

export async function book(ctx: Ctx, input: BookInput, options: BookOptions = {}): Promise<Reservation> {
  await lockBook(ctx)
  const force = options.force ?? false
  const rules = await loadRules(ctx)
  if (!force && periodsOn(rules, input.date).length === 0) {
    throw invalid('closed_that_day', 'The branch takes no bookings on that day')
  }
  if (input.date < (await today(ctx))) throw invalid('date_passed', 'That day has passed')
  const minutes = await minutesFor(ctx, rules, input.date, input.time)
  const start = instant(input.date, minutes)
  const period = slotsOn(rules, input.date).find((s) => s.minutes === minutes)?.period
  const duration = stayMinutes(rules, input.partySize, period)
  const tableIds = await place(ctx, {
    start,
    minutes: duration,
    party: input.partySize,
    wish: { seating: input.seating, smoking: input.smoking, needs: input.needs },
    tableIds: input.tableIds,
    holdKey: options.holdKey,
    pace: rules.coversPerQuarterHour,
    force,
    without: (await nightOn(ctx, input.date))?.taken,
  })
  const priced = await price(ctx, rules, { date: input.date, minutes, party: input.partySize, tableIds })
  const due = dueColumns(rules.deposits, priced, input.partySize)
  // A party that has to pay something on the page keeps the table only while it pays.
  const payBy =
    // Nothing is paid for a request until somebody has said yes.
    !options.confirmBy &&
    options.payWithinMinutes &&
    priced.spend &&
    due.depositFils > 0 &&
    (await takesOnline(ctx))
      ? new Date(ctx.now.getTime() + options.payWithinMinutes * MINUTE).toISOString()
      : null
  const guestId = input.phone
    ? await profileFor(
        ctx,
        { name: input.name, phone: input.phone, language: input.language, source: input.source },
        options.phone,
      )
    : null
  const row = await ctx.tx
    .insertInto('reservations.reservation')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: input.date,
      startsAt: new Date(start).toISOString(),
      durationMinutes: duration,
      partySize: input.partySize,
      tableIds,
      status: 'booked',
      source: input.source,
      name: input.name,
      phone: input.phone ?? null,
      language: input.language,
      guestId,
      madeFrom: options.phone?.madeFrom ?? null,
      phoneProven: options.phone?.proven ?? true,
      notes: input.notes || null,
      allergies: [...new Set(input.allergies)],
      allergyConsentAt: input.allergies.length && input.allergyConsent ? ctx.now.toISOString() : null,
      occasion: input.occasion ?? null,
      highChairs: input.highChairs,
      needs: [...new Set(input.needs)],
      seating: input.seating,
      smoking: input.smoking,
      // Nobody gives consent for a number that may not be theirs.
      marketingConsent: input.marketingConsent && (options.phone?.proven ?? true),
      overbooked: force,
      timeGivenAt: ctx.now.toISOString(),
      linkKey: newLinkKey(),
      requestKey: options.requestKey ?? null,
      channelId: options.channel?.id ?? null,
      channelName: options.channel?.name ?? null,
      channelRef: options.channel?.ref ?? null,
      createdAt: ctx.now.toISOString(),
      chosenByGuest: options.chosenByGuest ?? false,
      ageConfirmed: options.ageConfirmed ?? null,
      email: options.email ?? null,
      payBy,
      confirmBy: options.confirmBy ?? null,
      blind: options.blind ?? false,
      ...due,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await checkNeeds(ctx, row)
  await keepMinimum(ctx, row)
  // A request is announced when somebody says yes to it; until then the staff are asked.
  if (options.confirmBy) await askStaff(ctx, row)
  else await ctx.emit('reservations.booked', toEvent(row))
  if (force) {
    await ctx.audit('reservations.overbooked', {
      entity: 'reservation',
      entityId: row.id,
      details: { name: row.name, party: row.partySize },
    })
  }
  await changed(ctx, row.id)
  return toReservation(row, { blocked: await flagBlocked(ctx, row) })
}

async function askStaff(ctx: Ctx, row: Row): Promise<void> {
  await ctx.notify({
    kind: 'reservations.request',
    severity: 'warning',
    permission: 'reservations.manage',
    params: { name: row.name, at: row.startsAt },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.request:${row.id}`,
  })
}

/** Tells the staff when somebody on the do-not-serve list is coming, however the booking was made. */
async function flagBlocked(ctx: Ctx, row: Row): Promise<boolean> {
  // Also for a number nobody has proven: the warning goes to staff only, and nothing is written on the profile.
  const number = row.guestId || !row.phone ? null : normalisePhone(row.phone)
  const guestId = row.guestId ?? (number ? await guestByPhone(ctx, number) : null)
  if (!guestId || !(await blockedGuests(ctx, [guestId])).has(guestId)) return false
  await ctx.notify({
    kind: 'reservations.blocked_guest',
    severity: 'warning',
    permission: 'reservations.manage',
    params: { name: row.name, at: row.startsAt },
    link: `/host?date=${row.businessDay}`,
    dedupeKey: `reservations.blocked:${row.id}`,
  })
  return true
}

const OPEN = ['waiting', 'ready', 'booked', 'arrived', 'seated']

export async function change(
  ctx: Ctx,
  id: string,
  input: ChangeInput,
  options: { force?: boolean; holdKey?: string | undefined; chosenByGuest?: boolean; byGuest?: boolean } = {},
): Promise<Reservation> {
  await lockBook(ctx)
  const force = options.force ?? false
  const row = await getRow(ctx, id)
  if (!OPEN.includes(row.status)) throw conflict('reservation_over', 'This reservation is over')
  const rules = await loadRules(ctx)
  const moved = input.date !== undefined || input.time !== undefined
  if (moved && row.status !== 'booked') throw conflict('already_here', 'The party is already here')

  const party = input.partySize ?? row.partySize
  let date = row.businessDay
  let start = Date.parse(row.startsAt)
  let duration = input.durationMinutes ?? row.durationMinutes
  if (moved) {
    date = input.date ?? row.businessDay
    if (date < (await today(ctx))) throw invalid('date_passed', 'That day has passed')
    if (!force && periodsOn(rules, date).length === 0) {
      throw invalid('closed_that_day', 'The branch takes no bookings on that day')
    }
    const oldClock = new Date(start + 4 * 60 * MINUTE).toISOString().slice(11, 16)
    start = instant(date, await minutesFor(ctx, rules, date, input.time ?? oldClock))
  }
  const timeChanged = start !== Date.parse(row.startsAt)
  const partyChanged = party !== row.partySize
  if (partyChanged && input.durationMinutes === undefined) {
    // A longer stay for a bigger party, but never shorter than what was promised.
    duration = Math.max(duration, stayMinutes(rules, party))
  }

  const newNeeds = input.needs?.some((n) => !row.needs.includes(n)) ?? false
  let tableIds = row.tableIds
  const needsPlace =
    row.status !== 'waiting' &&
    (timeChanged ||
      partyChanged ||
      newNeeds ||
      input.tableIds !== undefined ||
      duration !== row.durationMinutes)
  if (needsPlace) {
    tableIds = await place(ctx, {
      start: row.status === 'seated' ? ctx.now.getTime() : start,
      minutes:
        row.status === 'seated'
          ? Math.max(
              15,
              Math.round(
                (Date.parse(row.seatedAt ?? row.startsAt) + duration * MINUTE - ctx.now.getTime()) / MINUTE,
              ),
            )
          : duration,
      party,
      wish: wishOf({ ...row, needs: input.needs ?? row.needs }),
      tableIds: input.tableIds,
      // A party that now says it needs something is placed again.
      keep: newNeeds ? undefined : row.tableIds,
      ignore: id,
      holdKey: options.holdKey,
      pace: timeChanged || partyChanged ? rules.coversPerQuarterHour : null,
      force,
    })
    if (row.status === 'seated') await refuseIfOccupied(ctx, tableIds, id)
  }
  const values: Changes = {
    businessDay: date,
    startsAt: new Date(start).toISOString(),
    durationMinutes: duration,
    partySize: party,
    tableIds,
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.phone === undefined ? {} : { phone: input.phone }),
    ...(input.notes === undefined ? {} : { notes: input.notes || null }),
    ...(input.allergies === undefined ? {} : { allergies: [...new Set(input.allergies)] }),
    // A list that changed was not the one agreed to, unless the yes comes with it.
    ...(input.allergyConsent
      ? { allergyConsentAt: ctx.now.toISOString() }
      : input.allergies !== undefined &&
          [...new Set(input.allergies)].sort().join() !== [...row.allergies].sort().join()
        ? { allergyConsentAt: null }
        : {}),
    ...(input.occasion === undefined ? {} : { occasion: input.occasion }),
    ...(input.highChairs === undefined ? {} : { highChairs: input.highChairs }),
    ...(input.needs === undefined ? {} : { needs: [...new Set(input.needs)] }),
    ...(row.status === 'booked' &&
    (partyChanged || timeChanged || [...tableIds].sort().join() !== [...row.tableIds].sort().join())
      ? await dueAfter(ctx, rules, row, {
          date,
          minutes: await minutesFor(ctx, rules, date, clockOf(start)),
          party,
          tableIds,
        })
      : partyChanged
        ? dueColumns(rules.deposits, { night: null, spend: spendOf(row) }, party, termsOf(row))
        : {}),
    ...(input.message ? { venueNote: input.message } : {}),
    ...(options.chosenByGuest === undefined ? {} : { chosenByGuest: options.chosenByGuest }),
    ...(timeChanged ? { lateMinutes: null, timeGivenAt: ctx.now.toISOString() } : {}),
    ...(force ? { overbooked: true } : {}),
    // The venue moved it or changed it: what stands now is what counts, for the refund rule too.
    ...(options.byGuest
      ? {}
      : {
          beforeRaise: null,
          ...(timeChanged && row.aheadRule
            ? { aheadRule: JSON.stringify({ ...(row.aheadRule as object), startsAt: new Date(start) }) }
            : {}),
        }),
  }
  const after = await update(ctx, id, values)
  await keepMinimum(ctx, after)
  if (needsPlace) await checkNeeds(ctx, after)
  // Food ordered ahead follows the booking to its new time, and hears of a new allergy.
  if (after.aheadOrderId) {
    if (timeChanged) await moveAheadOrder(ctx, after.aheadOrderId, after.startsAt)
    if (after.allergies.join() !== row.allergies.join()) {
      await tellAheadAllergies(ctx, after.aheadOrderId, after.allergies)
    }
  }
  const tablesChanged = [...after.tableIds].sort().join() !== [...row.tableIds].sort().join()
  if (
    (timeChanged || partyChanged || tablesChanged || input.message) &&
    !['waiting', 'ready'].includes(row.status)
  ) {
    await ctx.emit('reservations.changed', {
      ...toEvent(after),
      ...(input.message ? { message: input.message } : {}),
    })
  }
  // A table that is already eating has to hear it too.
  if (
    after.notes !== row.notes ||
    after.occasion !== row.occasion ||
    after.allergies.join() !== row.allergies.join()
  ) {
    await ctx.emit('reservations.noted', toEvent(after))
  }
  await ctx.audit(force ? 'reservations.overbooked' : 'reservations.changed', {
    entity: 'reservation',
    entityId: id,
    details: { name: after.name, party: after.partySize, at: after.startsAt },
  })
  await changed(ctx, id)
  return toReservation(after)
}

/**
 * A booking that came from the other server, where the table was still free, while it was given away here. It moves to
 * another table, or stays without one and the host is told. The guest keeps the booking either way.
 */
export async function settleArrival(ctx: Ctx, id: string): Promise<void> {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  const start = Date.parse(row.startsAt)
  if (row.status !== 'booked' || row.tableIds.length === 0 || start < ctx.now.getTime()) return
  const end = start + row.durationMinutes * MINUTE
  const all = await tables(ctx)
  const busy = await holdings(ctx, start, end, id)
  const free = new Set(freeTables(all, busy, start, end).map((t) => t.id))
  if (row.overbooked || row.tableIds.every((tableId) => free.has(tableId))) return
  const wish = wishOf(row)
  const other = chooseTables(all, busy, start, end, row.partySize, wish)
  const moved = await update(ctx, id, other ? { tableIds: other } : { tableIds: [], overbooked: true })
  await keepMinimum(ctx, moved)
  if (!other) {
    await ctx.notify({
      kind: 'reservations.no_table_left',
      severity: 'critical',
      permission: 'reservations.manage',
      params: { name: row.name, party: row.partySize, at: row.startsAt },
      link: `/host?date=${row.businessDay}`,
      dedupeKey: `reservations.no_table_left:${id}:${row.startsAt}`,
    })
  }
  await changed(ctx, id)
}

// ---------------------------------------------------------------- the day: arrive, seat, leave

/** Nobody is sat on a table where another party or an open order still is. */
async function refuseIfOccupied(ctx: Ctx, tableIds: string[], reservationId: string) {
  const now = ctx.now.getTime()
  const mine = await ctx.tx
    .selectFrom('reservations.reservation')
    .select('orderId')
    .where('id', '=', reservationId)
    .executeTakeFirst()
  const parties = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'tableIds'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'seated')
    .where('id', '!=', reservationId)
    .execute()
  const orders = await ctx.tx
    .selectFrom('reservations.occupancy')
    .select(['orderId', 'tableIds'])
    .where('branchId', '=', ctx.branch)
    .where('closedAt', 'is', null)
    .where('openedAt', '>', new Date(now - 12 * 60 * MINUTE).toISOString())
    .execute()
  const taken = new Set(
    [...parties, ...orders.filter((o) => o.orderId !== mine?.orderId)].flatMap((p) => p.tableIds),
  )
  if (tableIds.some((id) => taken.has(id))) {
    throw conflict('table_occupied', 'Somebody is still sitting at this table')
  }
}

/** Tables free from now for this party: the given ones, the ones it already has, or the best others. */
async function tablesNow(ctx: Ctx, row: Row, given: string[] | undefined): Promise<string[]> {
  const chosen = await place(ctx, {
    start: ctx.now.getTime(),
    // A party may take its own or a picked table even when the next booking is close: the host decides.
    minutes: given?.length ? 1 : row.durationMinutes,
    keepMinutes: 1,
    party: row.partySize,
    wish: wishOf(row),
    tableIds: given,
    keep: row.tableIds,
    ignore: row.id,
    pace: null,
    force: false,
  })
  await refuseIfOccupied(ctx, chosen, row.id)
  return chosen
}

export interface StatusInput {
  action: StatusAction
  tableIds?: string[] | undefined
  lateMinutes?: number | undefined
  reason?: string | undefined
  waiveFee?: boolean | undefined
  anyway?: boolean | undefined
}

export async function setStatus(ctx: Ctx, id: string, input: StatusInput): Promise<Reservation> {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  const status = nextStatus(row.status as Reservation['status'], input.action)
  // The same button pressed twice does nothing the second time.
  if (!status) {
    const same = {
      arrive: 'arrived',
      seat: 'seated',
      ready: 'ready',
      cancel: 'cancelled',
      no_show: 'no_show',
      finish: 'left',
    }
    if ((same as Record<string, string>)[input.action] === row.status) return toReservation(row)
    throw conflict('wrong_step', 'This cannot be done with this reservation now')
  }
  if (status === 'no_show' && row.status === 'booked') {
    // Nobody has failed to come before the time they were to come, and the few minutes the venue allows.
    const from = Date.parse(row.startsAt) + (await loadRules(ctx)).graceMinutes * MINUTE
    if (ctx.now.getTime() < from) {
      throw invalid('no_show_early', 'It is too early to record that they did not come')
    }
  }
  const now = ctx.now.toISOString()
  if ((input.action === 'seat' || input.action === 'arrive') && row.status === 'booked' && !input.anyway) {
    // One press on another day's page would take a table tonight and put that booking's deposit on tonight's bill.
    if (row.businessDay !== (await today(ctx))) {
      throw conflict('not_today', 'This booking is for another day', { day: row.businessDay })
    }
  }
  // Whoever seats, receives or calls off a request has answered it.
  const values: Changes = { status, confirmBy: null }
  const booked = row.source !== 'walk_in'
  if (input.waiveFee && (input.action === 'cancel' || input.action === 'no_show')) values.noShowFeeFils = 0
  if (input.action === 'arrive') values.arrivedAt = now
  if (input.action === 'late') values.lateMinutes = input.lateMinutes ?? 15
  if (input.action === 'unseat') {
    await assertNothingOrdered(ctx, { reservationId: id, orderId: row.orderId })
    values.seatedAt = null
    values.arrivedAt = null
    // Somebody who walked in has no booking to go back to.
    if (row.source === 'walk_in') {
      values.status = 'cancelled'
      values.cancelledAt = now
      values.cancelReason = NOT_SEATED
    }
  }
  if (input.action === 'finish') values.leftAt = now
  if (input.action === 'seat') {
    values.tableIds = await tablesNow(ctx, row, input.tableIds)
    values.seatedAt = now
    values.arrivedAt = row.arrivedAt ?? now
    if (row.status === 'waiting' || row.status === 'ready') {
      values.startsAt = now
      values.businessDay = await today(ctx)
    }
  }
  if (input.action === 'ready') values.tableIds = await tablesNow(ctx, row, input.tableIds)
  if (input.action === 'cancel') {
    values.cancelledAt = now
    values.cancelReason = input.reason ?? null
    const hours = lateHours(row) ?? ruleFor((await loadRules(ctx)).deposits, row.partySize)?.lateCancelHours
    // The fee only stands for a cancellation that came too late.
    const late = hours !== undefined && ctx.now.getTime() > Date.parse(row.startsAt) - hours * 60 * MINUTE
    if (!late) values.noShowFeeFils = 0
  }
  if (input.action === 'restore') {
    values.cancelledAt = null
    values.cancelReason = null
    if (!booked) values.status = 'waiting'
    else {
      const rules = await loadRules(ctx)
      const spend = spendOf(row)
      values.noShowFeeFils = spend
        ? amountsOf(spend, row.partySize).feeFils
        : amountsDue(rules.deposits, row.partySize, termsOf(row)).noShowFeeFils
      values.tableIds = await place(ctx, {
        start: Date.parse(row.startsAt),
        minutes: row.durationMinutes,
        party: row.partySize,
        wish: NO_WISH,
        keep: row.tableIds,
        ignore: row.id,
        pace: null,
        force: false,
      })
    }
  }
  if ((input.action === 'seat' || input.action === 'arrive') && !row.guestId && row.phone) {
    values.guestId = await newProfileFor(ctx, row)
  }
  let after = await update(ctx, id, values)
  if (input.action === 'restore' && (await runsThisBranch(ctx))) await undoBookingFee(ctx, id)
  if (input.action === 'restore' && (await returnGivenUpFood(ctx, row))) after = await getRow(ctx, id)
  if (['cancel', 'no_show', 'restore', 'seat'].includes(input.action)) await keepMinimum(ctx, after)
  if (input.action === 'cancel' || input.action === 'no_show') {
    // A booking let go because it was not paid for is not one the venue called off.
    await endAhead(ctx, row, input.action, input.waiveFee === true && input.reason !== NOT_PAID)
  }

  // Seated from the waiting list, or given a table only now, is the first time an order can be opened.
  const firstTable = !after.orderId && (row.status === 'waiting' || row.tableIds.length === 0)
  if (input.action === 'arrive' || (input.action === 'seat' && (!row.arrivedAt || firstTable))) {
    await ctx.emit('reservations.arrived', {
      ...toEvent(after),
      orderId: after.orderId,
      trainingId: await practiceShift(ctx),
      durationMinutes: after.durationMinutes,
    })
  } else if (input.action === 'seat' && after.tableIds.join() !== row.tableIds.join()) {
    await ctx.emit('reservations.changed', toEvent(after))
  }
  if (input.action === 'ready') await ctx.emit('reservations.table_ready', toEvent(after))
  // Here and now, not through an event: one delivered late could close the order of a party seated again since.
  if (input.action === 'unseat') await closeNotSeated(ctx, { reservationId: id, orderId: row.orderId })
  if (input.action === 'finish') await ctx.emit('reservations.left', toEvent(after))
  if (input.action === 'no_show') await ctx.emit('reservations.no_show', toEvent(after))
  if (input.action === 'cancel' && booked) {
    await ctx.emit('reservations.cancelled', { ...toEvent(after), reason: after.cancelReason })
  }
  if (input.action === 'restore' && booked) await ctx.emit('reservations.booked', toEvent(after))
  if (['cancel', 'no_show', 'restore', 'unseat'].includes(input.action)) {
    await ctx.audit(`reservations.${input.action}`, {
      entity: 'reservation',
      entityId: id,
      details: { name: after.name, reason: after.cancelReason },
    })
  }
  await changed(ctx, id)
  return toReservation(after)
}

export const cancel = (ctx: Ctx, id: string, reason?: string) =>
  setStatus(ctx, id, { action: 'cancel', reason })

// ---------------------------------------------------------------- walk-ins and the waiting list

async function waiting(ctx: Ctx) {
  return ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'partySize', 'durationMinutes'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'waiting')
    .where('businessDay', '=', await today(ctx))
    .orderBy('id')
    .execute()
}

/** An honest wait: tables in use, bookings coming and the people already waiting all count. */
export async function quoteWait(
  ctx: Ctx,
  partySize: number,
): Promise<{ minutes: number | null; ahead: number }> {
  const rules = await loadRules(ctx)
  const now = ctx.now.getTime()
  const ahead = await waiting(ctx)
  const minutes = waitMinutes({
    tables: await tables(ctx),
    busy: await holdings(ctx, now, now + 8 * 60 * MINUTE),
    now,
    ahead: ahead.map((w) => ({ party: w.partySize, stay: w.durationMinutes })),
    party: partySize,
    stay: stayMinutes(rules, partySize),
  })
  return { minutes, ahead: ahead.length }
}

async function insertNow(
  ctx: Ctx,
  input: PartyInput,
  values: {
    status: 'seated' | 'waiting'
    tableIds: string[]
    quotedMinutes: number | null
    duration: number
    phone?: PhoneProof | undefined
  },
): Promise<Row> {
  const name = input.name?.trim() || (input.language === 'ar' ? 'بدون حجز' : 'Walk-in')
  const guestId =
    input.phone && input.name
      ? await profileFor(
          ctx,
          { name, phone: input.phone, language: input.language, source: 'walk_in' },
          values.phone,
        )
      : null
  const now = ctx.now.toISOString()
  const seated = values.status === 'seated'
  return ctx.tx
    .insertInto('reservations.reservation')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: await today(ctx),
      startsAt: now,
      durationMinutes: values.duration,
      partySize: input.partySize,
      tableIds: values.tableIds,
      status: values.status,
      source: 'walk_in',
      name,
      phone: input.phone ?? null,
      language: input.language,
      guestId,
      madeFrom: values.phone?.madeFrom ?? null,
      phoneProven: values.phone?.proven ?? true,
      notes: input.notes || null,
      allergies: [...new Set(input.allergies)],
      allergyConsentAt: input.allergies.length && input.allergyConsent ? ctx.now.toISOString() : null,
      occasion: input.occasion ?? null,
      highChairs: input.highChairs,
      needs: [...new Set(input.needs)],
      seating: input.seating,
      smoking: input.smoking,
      marketingConsent: input.marketingConsent,
      quotedMinutes: values.quotedMinutes,
      timeGivenAt: now,
      linkKey: newLinkKey(),
      arrivedAt: now,
      seatedAt: seated ? now : null,
      createdAt: now,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
}

/** A party that came without booking and sits down now. */
export async function walkIn(ctx: Ctx, input: PartyInput): Promise<Reservation> {
  await lockBook(ctx)
  const rules = await loadRules(ctx)
  const duration = stayMinutes(rules, input.partySize)
  const want = {
    start: ctx.now.getTime(),
    party: input.partySize,
    wish: { seating: input.seating, smoking: input.smoking, needs: input.needs },
    tableIds: input.tableIds,
    pace: null,
    force: false,
  }
  // Without a chosen table only one that stays free for the whole visit is offered.
  const tableIds = await place(ctx, { ...want, minutes: input.tableIds?.length ? 1 : duration })
  await refuseIfOccupied(ctx, tableIds, ctx.newId())
  const row = await insertNow(ctx, input, { status: 'seated', tableIds, quotedMinutes: null, duration })
  await ctx.emit('reservations.arrived', {
    ...toEvent(row),
    orderId: null,
    durationMinutes: row.durationMinutes,
    trainingId: await practiceShift(ctx),
  })
  await changed(ctx, row.id)
  return toReservation(row, { blocked: await flagBlocked(ctx, row) })
}

export async function addToWaitlist(
  ctx: Ctx,
  input: WaitlistInput,
  proof?: PhoneProof,
): Promise<Reservation> {
  await lockBook(ctx)
  const rules = await loadRules(ctx)
  const quote = await quoteWait(ctx, input.partySize)
  const row = await insertNow(ctx, input, {
    status: 'waiting',
    phone: proof,
    tableIds: [],
    quotedMinutes: quote.minutes,
    duration: stayMinutes(rules, input.partySize),
  })
  await changed(ctx, row.id)
  return toReservation(row, { blocked: await flagBlocked(ctx, row) })
}

/** The last date the public page offers. */
export const lastDate = (date: string, rules: BookingRules) => addDays(date, rules.maxDaysAhead)
