import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { BodyOf, BookingRules, GuestPlan, reservationsApi, TablePriceTerms } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { getFloorPlan, guestPictures } from '../../floor/index.ts'
import { getBranch } from '../../identity/index.ts'
import { nightAge, nightOn } from '../../nightlife/index.ts'
import {
  chooseTables,
  freeTables,
  paceAllows,
  slotsOn,
  stayMinutes,
  tablesWith,
} from '../domain/availability.ts'
import { amountsOf } from '../domain/spend.ts'
import { holdings, tables, today } from './floor.ts'
import { loadRules } from './rules.ts'
import { dueColumns, priceWith } from './terms.ts'

const MINUTE = 60_000
/** A stranger tapping tables cannot hold more than a part of the room at once. */
const HOLDS_ANYWAY = 3

export async function onlineOpen(ctx: Ctx, party: number): Promise<BookingRules> {
  const rules = await loadRules(ctx)
  if (!rules.online || (await getBranch(ctx)).status !== 'active') {
    throw invalid('online_closed', 'Online booking is not open. Please call us')
  }
  if (party < rules.onlineMinParty || party > rules.onlineMaxParty) {
    throw invalid('party_by_phone', 'For a party of this size, please call us')
  }
  return rules
}

/** Days of the calendar, and whether a party of this size still fits on each. */
export async function onlineDays(ctx: Ctx, party: number, ignore?: string) {
  const rules = await onlineOpen(ctx, party)
  const first = await today(ctx)
  const earliest = ctx.now.getTime() + rules.noticeMinutes * MINUTE
  const days = Array.from({ length: rules.maxDaysAhead + 1 }, (_, i) => {
    const date = addDays(first, i)
    return { date, slots: slotsOn(rules, date).filter((s) => s.at >= earliest) }
  })
  const all = await tables(ctx)
  const slots = days.flatMap((d) => d.slots)
  const from = slots[0]?.at
  const busy =
    from === undefined ? [] : await holdings(ctx, from, (slots.at(-1)?.at ?? from) + 12 * 60 * MINUTE, ignore)
  const arrivals = busy.filter((b) => b.reservationId).map((b) => ({ at: b.start, party: b.party }))
  return days.map((day) => ({
    date: day.date,
    free: day.slots.some(
      (slot) =>
        paceAllows(rules.coversPerQuarterHour, arrivals, slot.at, party) &&
        chooseTables(all, busy, slot.at, slot.at + stayMinutes(rules, party, slot.period) * MINUTE, party) !==
          null,
    ),
  }))
}

interface Ask {
  date: string
  time: string
  partySize: number
  /** The guest's own booking, when they move it. */
  ignore?: string | undefined
  holdKey?: string | undefined
}

/** The tables of the venue at one time as a guest may see them, and the tables each choice takes. */
export async function planAt(ctx: Ctx, ask: Ask) {
  const rules = await onlineOpen(ctx, ask.partySize)
  const slot = slotsOn(rules, ask.date).find((s) => s.time === ask.time)
  const first = await today(ctx)
  if (ask.date < first || ask.date > addDays(first, rules.maxDaysAhead)) {
    throw invalid('date_not_open', 'This date cannot be booked online')
  }
  if (!slot || slot.at < ctx.now.getTime() + rules.noticeMinutes * MINUTE) {
    throw conflict('no_table_free', 'No table is free for this party at this time')
  }
  const party = ask.partySize
  const end = slot.at + stayMinutes(rules, party, slot.period) * MINUTE
  const floor = await getFloorPlan(ctx)
  const busy = await holdings(ctx, slot.at, end, ask.ignore, ask.holdKey)
  const night = await nightOn(ctx, ask.date)
  const inPace = paceAllows(
    rules.coversPerQuarterHour,
    busy.filter((b) => b.reservationId).map((b) => ({ at: b.start, party: b.party })),
    slot.at,
    party,
  )
  const free = inPace
    ? freeTables(floor.tables, busy, slot.at, end).filter((t) => !night?.taken.has(t.id))
    : []
  const freeIds = new Set(free.map((t) => t.id))

  const branch = await getBranch(ctx)
  const drinking = await nightAge(ctx, ask.date)
  // The law keeps the young out of bars and clubs that serve alcohol, and out of places where shisha is smoked.
  const door =
    drinking !== null &&
    (night !== null || branch.venueTypes.some((v) => v === 'bar' || v === 'lounge' || v === 'nightclub'))
      ? drinking
      : null
  const shisha = branch.shishaLicensed || branch.venueTypes.includes('shisha')
  const smoking = new Set(floor.areas.filter((a) => a.smoking).map((a) => a.id))
  const ageOf = (areaId: string) => door ?? (shisha && smoking.has(areaId) ? 18 : null)

  const areaOf = new Map(floor.tables.map((t) => [t.id, t.areaId]))
  const priceOf = (tableIds: string[]): TablePriceTerms | null => {
    const sitting = { date: ask.date, minutes: slot.minutes, party, tableIds }
    const priced = priceWith(rules, night, areaOf, sitting)
    if (priced.spend) {
      const amounts = amountsOf(priced.spend, party)
      return amounts.minSpendFils || amounts.payFils || amounts.feeFils ? amounts : null
    }
    const due = dueColumns(rules.deposits, priced, party)
    if (!due.depositFils && !due.noShowFeeFils) return null
    return {
      minSpendFils: 0,
      payFils: due.depositFils,
      prepay: false,
      feeFils: due.noShowFeeFils,
      lateCancelHours:
        [...rules.deposits].filter((r) => party >= r.minParty).sort((a, b) => b.minParty - a.minParty)[0]
          ?.lateCancelHours ?? 0,
    }
  }

  const chosen = new Map<string, string[]>()
  const planTables: GuestPlan['tables'] = floor.tables.map((t) => {
    const joined = freeIds.has(t.id) ? tablesWith(free, t.id, party) : null
    const status =
      t.features.includes('phone_only') || t.minSeats > party
        ? 'call'
        : !freeIds.has(t.id)
          ? 'taken'
          : joined
            ? 'free'
            : 'too_small'
    if (status === 'free' && joined) chosen.set(t.id, joined)
    const { id, areaId, name, seats, kind, features, x, y, width, height, rotation, shape } = t
    return {
      id,
      areaId,
      name,
      seats,
      kind,
      features,
      x,
      y,
      width,
      height,
      rotation,
      shape,
      status,
      joins:
        status === 'free' && joined
          ? floor.tables.filter((o) => o.id !== id && joined.includes(o.id)).map((o) => o.name)
          : [],
      price: status === 'free' ? priceOf(joined ?? [id]) : priceOf([id]),
      ageAsk: ageOf(areaId),
    }
  })
  return { rules, slot, floor, night, chosen, planTables, priceOf, door }
}

export async function guestPlan(ctx: Ctx, ask: Ask): Promise<GuestPlan> {
  const { rules, slot, floor, night, planTables, priceOf, door } = await planAt(ctx, ask)
  const used = new Set(floor.tables.map((t) => t.areaId))
  return {
    time: slot.time,
    at: new Date(slot.at).toISOString(),
    holdMinutes: rules.holdMinutes,
    offerBetter: rules.offerBetter,
    eventNight: night !== null,
    areas: floor.areas
      .filter((a) => used.has(a.id))
      .map(({ id, name, nameAr, smoking, outdoor, sunFrom, sunTo, noise, room }) => ({
        sunFrom,
        sunTo,
        noise,
        id,
        name,
        nameAr,
        smoking,
        outdoor,
        // The drawing it was traced from is the venue's own paper.
        room: { ...room, backdrop: null },
      })),
    tables: planTables,
    pictures: await guestPictures(ctx),
    anyTable: { price: priceOf([]), ageAsk: door },
  }
}

/** The tables a pick takes, or why it cannot be picked. */
export async function pickTables(ctx: Ctx, ask: Ask & { tableId: string }) {
  const plan = await planAt(ctx, ask)
  const table = plan.planTables.find((t) => t.id === ask.tableId)
  const tableIds = plan.chosen.get(ask.tableId)
  if (!table || !tableIds) {
    throw conflict('table_taken', 'This table is no longer free. Please pick another')
  }
  return { ...plan, table, tableIds }
}

export function ageNeeded(ask: number | null | undefined, confirmed: number | undefined): void {
  if (ask && (confirmed ?? 0) < ask) {
    throw invalid('age_needed', `Please confirm that everybody is at least ${ask}`, { age: ask })
  }
}

const holdRows = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('reservations.hold')
    .where('branchId', '=', ctx.branch)
    .where('expiresAt', '>', ctx.now.toISOString())

const sameKey = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Lets a hold go. Nothing is removed: it simply ends now. */
export async function releaseHold(ctx: Ctx, key: string | undefined): Promise<void> {
  if (!key) return
  for (const hold of await holdRows(ctx).select(['id', 'key']).execute()) {
    if (!sameKey(hold.key, key)) continue
    await ctx.tx
      .updateTable('reservations.hold')
      .set({ expiresAt: ctx.now.toISOString() })
      .where('id', '=', hold.id)
      .execute()
  }
}

/** Holds the picked table while the guest decides. The caller holds the lock of the bookings. */
export async function holdTable(ctx: Ctx, input: BodyOf<typeof reservationsApi.onlineHold>) {
  await releaseHold(ctx, input.holdKey)
  const { rules, slot, tableIds, floor } = await pickTables(ctx, input)
  // Only what is held for the same hours counts: holds for another day must not stop anybody tonight.
  const minutes = stayMinutes(rules, input.partySize, slot.period)
  const end = slot.at + minutes * MINUTE
  const beside = (await holdRows(ctx).select(['tableIds', 'startsAt', 'durationMinutes']).execute()).filter(
    (h) => Date.parse(h.startsAt) < end && Date.parse(h.startsAt) + h.durationMinutes * MINUTE > slot.at,
  )
  // Counted in tables, so that a few large parties cannot hold several times as much.
  const held = beside.reduce((sum, h) => sum + h.tableIds.length, 0)
  if (held + tableIds.length > Math.max(HOLDS_ANYWAY, Math.ceil(floor.tables.length / 3))) {
    throw conflict('too_many_holds', 'Many guests are booking right now. You can still book')
  }
  const holdKey = randomBytes(18).toString('base64url')
  const expiresAt = new Date(ctx.now.getTime() + rules.holdMinutes * MINUTE).toISOString()
  await ctx.tx
    .insertInto('reservations.hold')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      tableIds,
      startsAt: new Date(slot.at).toISOString(),
      durationMinutes: minutes,
      partySize: input.partySize,
      expiresAt,
      key: holdKey,
    })
    .execute()
  return { holdKey, expiresAt }
}
