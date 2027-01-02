import {
  type HotelPackageInput,
  HotelProvider,
  type HotelSettings,
  type PackageChargeInput,
  type RoomChargeInput,
  type RoomLookup,
  type RoomPosting,
} from '@mubinflow/contracts'
import { idTime, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { alcoholicItems, singleDrinksHere } from '../../catalog/index.ts'
import { getBranch } from '../../identity/index.ts'
import { chargeHouseAccount, paymentsOnNoAccount } from '../../ledger/index.ts'
import { checkForPayment, orderView } from '../../ordering/index.ts'
import { payFromAccount } from '../../payments/index.ts'
import { packageUse } from '../domain/hotel.ts'
import { hotelSystem, NEEDED_BY_PROVIDER } from '../infrastructure/hotel-system.ts'
import { HOTEL, requireVenue, tradingDay } from './venue.ts'

const SETTING = 'segments.hotel'
const Stored = z.object({ provider: HotelProvider, accountId: z.string().nullish() })

const testAllowed = (ctx: Ctx) => ctx.services.config.env !== 'production'
const stored = (ctx: Ctx) => ctx.setting(SETTING, Stored, { provider: 'none' })
const provider = async (ctx: Ctx) => (await stored(ctx)).provider
const systemOf = async (ctx: Ctx) => hotelSystem(await provider(ctx), testAllowed(ctx))

/** With a hotel system connected, a room is charged through it: the till's free-text button reaches no hotel. */
export async function assertTillRoomCharge(ctx: Ctx, method: string): Promise<void> {
  if (method !== 'room_charge') return
  const branch = await getBranch(ctx)
  if (!branch.venueTypes.some((t) => (HOTEL as readonly string[]).includes(t))) return
  if (await systemOf(ctx)) {
    throw conflict('use_room_charge', 'Use "Charge to a room", so that the hotel gets the charge')
  }
}

export async function hotelSettings(ctx: Ctx): Promise<HotelSettings> {
  await requireVenue(ctx, HOTEL)
  const chosen = await provider(ctx)
  const works = hotelSystem(chosen, testAllowed(ctx)) !== null
  return {
    provider: chosen,
    connected: works,
    missing: chosen === 'none' || works ? [] : NEEDED_BY_PROVIDER[chosen],
    testAvailable: testAllowed(ctx),
    accountId: (await stored(ctx)).accountId ?? null,
    unbookedFils: (await earlierCharges(ctx)).reduce((s, c) => s + c.fils, 0),
  }
}

/**
 * What this outlet charged rooms and packages that no account carries, less what was given back of it: a give-back is
 * taken off the charges of the same bill.
 */
async function earlierCharges(ctx: Ctx) {
  if (!(await stored(ctx)).accountId) return []
  const rows = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select(['kind', 'checkId', 'paymentId', 'amountFils', 'businessDay', 'packageCode'])
    .where('branchId', '=', ctx.branch)
    .orderBy('at')
    .execute()
  const open = await paymentsOnNoAccount(
    ctx,
    rows.filter((r) => r.kind !== 'reversal').map((r) => r.paymentId),
  )
  const bill = (r: { checkId: string; packageCode: string | null }) => `${r.checkId}:${r.packageCode ?? ''}`
  const back = new Map<string, number>()
  for (const r of rows) {
    if (r.kind === 'reversal') back.set(bill(r), (back.get(bill(r)) ?? 0) + r.amountFils)
  }
  const out: { paymentId: string; checkId: string; date: string; fils: number }[] = []
  for (const r of rows) {
    if (r.kind === 'reversal' || !open.has(r.paymentId)) continue
    const off = Math.min(r.amountFils, back.get(bill(r)) ?? 0)
    back.set(bill(r), (back.get(bill(r)) ?? 0) - off)
    if (r.amountFils > off) {
      out.push({ paymentId: r.paymentId, checkId: r.checkId, date: r.businessDay, fils: r.amountFils - off })
    }
  }
  return out
}

/** New entries on the account, dated the day each was charged. The books already hold the money as owed. */
export async function bookEarlierCharges(ctx: Ctx) {
  await requireVenue(ctx, HOTEL)
  await ctx.lock(`segments.hotel_account:${ctx.branch}`)
  const { accountId } = await stored(ctx)
  if (!accountId) throw invalid('account_required', 'Choose the account')
  const charges = await earlierCharges(ctx)
  for (const c of charges) {
    const check = await checkForPayment(ctx, c.checkId)
    await chargeHouseAccount(ctx, {
      accountId,
      paymentId: c.paymentId,
      amountFils: c.fils,
      number: String(check?.orderNumber ?? ''),
      date: c.date,
    })
  }
  await ctx.audit('segments.hotel_charges_booked', {
    details: { accountId, count: charges.length, amountFils: charges.reduce((s, c) => s + c.fils, 0) },
  })
  await ctx.live('segments')
  return { ok: true as const }
}

export async function saveHotelSettings(
  ctx: Ctx,
  input: { provider?: HotelProvider | undefined; accountId?: string | null | undefined },
) {
  await requireVenue(ctx, HOTEL)
  if (input.provider === 'test' && !testAllowed(ctx)) {
    throw invalid('test_system_off', 'The practice hotel system is not offered on a live system')
  }
  await ctx.lock(SETTING)
  const before = await stored(ctx)
  const next = {
    provider: input.provider ?? before.provider,
    accountId: input.accountId === undefined ? (before.accountId ?? null) : input.accountId,
  }
  await ctx.saveSetting(SETTING, next)
  await ctx.audit('segments.hotel_system_set', { details: next })
  await ctx.live('segments')
  return { ok: true as const }
}

export async function listPackages(ctx: Ctx) {
  await requireVenue(ctx, HOTEL)
  return ctx.tx
    .selectFrom('segments.package')
    .select([
      'id',
      'code',
      'name',
      'nameAr',
      'perPersonFils',
      'active',
      'excludedItemIds',
      'limitPerBillFils',
      'fromTime',
      'toTime',
      'childFils',
    ])
    .where('branchId', '=', ctx.branch)
    .orderBy('code')
    .execute()
}

export async function savePackage(ctx: Ctx, id: string, input: z.output<typeof HotelPackageInput>) {
  await requireVenue(ctx, HOTEL)
  await ctx.lock(`segments.package:${ctx.branch}`)
  const taken = await ctx.tx
    .selectFrom('segments.package')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('code', '=', input.code)
    .where('id', '<>', id)
    .executeTakeFirst()
  if (taken) throw conflict('package_code_taken', 'Another package already has this code')
  const values = {
    ...input,
    nameAr: input.nameAr || null,
    limitPerBillFils: input.limitPerBillFils ?? null,
    fromTime: input.fromTime || null,
    toTime: input.toTime || null,
    childFils: input.childFils ?? null,
  }
  await ctx.tx
    .insertInto('segments.package')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('segments.package.branchId', '=', ctx.branch))
    .execute()
  await ctx.audit('segments.package_saved', {
    entity: 'package',
    entityId: id,
    details: { code: input.code, perPersonFils: input.perPersonFils },
  })
  await ctx.live('segments')
  return { ok: true as const }
}

function inHours(at: Date, pack: { fromTime: string | null; toTime: string | null }): boolean {
  const { fromTime: from, toTime: to } = pack
  if (!from || !to) return true
  const now = new Date(at.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16)
  // A window that runs past midnight is two pieces.
  return from <= to ? now >= from && now < to : now >= from || now < to
}

/**
 * How much of what is still open a package may pay: the bill less its share of left-out dishes, and of dishes ordered
 * outside its hours. Each dish counts by when it was ordered, not when the table was opened.
 */
async function coveredOf(
  ctx: Ctx,
  check: { checkId: string; orderId: string; totalFils: number; openFils: number },
  pack: { excludedItemIds: readonly string[]; fromTime: string | null; toTime: string | null },
): Promise<number> {
  const { fromTime, toTime } = pack
  let excluded = pack.excludedItemIds
  const order = await orderView(ctx, check.orderId)
  // Abu Dhabi: a meal package pours no alcohol for its one price.
  if (await singleDrinksHere(ctx)) {
    const drinks = await alcoholicItems(
      ctx,
      order.lines.flatMap((l) => l.menuItemId ?? []),
    )
    excluded = [...excluded, ...drinks]
  }
  if (excluded.length === 0 && !(fromTime && toTime)) return check.openFils
  const itemOf = new Map(order.lines.map((l) => [l.id, l.menuItemId]))
  const lines = order.checks.find((c) => c.id === check.checkId)?.lines ?? []
  const all = lines.reduce((s, l) => s + l.amountFils, 0)
  const late = lines.filter((l) => !inHours(new Date(idTime(l.lineId)), pack))
  if (late.length > 0 && late.length === lines.length) {
    const hours = { from: fromTime, to: toTime }
    throw conflict('package_hours', `The package is good from ${fromTime} to ${toTime}`, hours)
  }
  const left = lines
    .filter((l) => late.includes(l) || excluded.includes(itemOf.get(l.lineId) ?? ''))
    .reduce((s, l) => s + l.amountFils, 0)
  if (all === 0) return 0
  // What the package already paid on this bill counts against the covered part.
  const covered =
    Math.round((check.totalFils * (all - left)) / all) - (await paidByPackage(ctx, check.checkId))
  return Math.max(0, Math.min(covered, check.openFils))
}

async function usedOn(ctx: Ctx, room: string, day: string): Promise<number> {
  const row = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select(
      sql<number>`coalesce(sum(case when kind = 'package' then amount_fils else -amount_fils end), 0)::int`.as(
        'fils',
      ),
    )
    .where('branchId', '=', ctx.branch)
    .where('room', '=', room)
    .where('allowanceDay', '=', day)
    .where('packageCode', 'is not', null)
    .executeTakeFirstOrThrow()
  return row.fils
}

/** The stay and its package, as far as a connected hotel system knows them. */
async function lookUp(ctx: Ctx, room: string) {
  const system = await systemOf(ctx)
  const stay = (await system?.findStay(room)) ?? null
  const pack = stay?.packageCode
    ? await ctx.tx
        .selectFrom('segments.package')
        .selectAll()
        .where('branchId', '=', ctx.branch)
        .where('code', '=', stay.packageCode)
        .where('active', '=', true)
        .executeTakeFirst()
    : undefined
  return { system, stay, pack }
}

export async function lookUpRoom(ctx: Ctx, room: string): Promise<RoomLookup> {
  await requireVenue(ctx, HOTEL)
  const { system, stay, pack } = await lookUp(ctx, room)
  const left = pack
    ? packageUse({
        perPersonFils: pack.perPersonFils,
        persons: stay?.persons ?? 1,
        usedFils: await usedOn(ctx, room, await tradingDay(ctx)),
        openFils: 0,
      }).leftFils
    : null
  return {
    connected: system !== null,
    stay,
    packageLeftFils: left,
    packageName: pack?.name ?? null,
    childRate: pack?.childFils != null,
  }
}

interface NewPosting {
  id: string
  kind: RoomPosting['kind']
  room: string
  guestName: string
  packageCode: string | null
  checkId: string
  paymentId: string
  amountFils: number
  /** Never to be sent. */
  dropped?: boolean
  /** The day whose package allowance this counts against. Today when not given. */
  allowanceDay?: string | null
}

/** What the till never collects is owed by the hotel: it goes on the hotel's account, where one is chosen. */
async function oweByHotel(ctx: Ctx, paymentId: string, checkId: string, amountFils: number): Promise<void> {
  const { accountId } = await stored(ctx)
  if (!accountId) return
  const check = await checkForPayment(ctx, checkId)
  await chargeHouseAccount(ctx, {
    accountId,
    paymentId,
    amountFils,
    number: String(check?.orderNumber ?? ''),
    date: await tradingDay(ctx),
  })
}

/** Writes the posting down and, when there is a hotel system, has it sent once this work is saved. */
export async function addPosting(ctx: Ctx, posting: NewPosting): Promise<void> {
  // Only a room charge, and what is given back of one, concerns the room.
  const send = (await systemOf(ctx)) !== null && posting.packageCode === null
  const { dropped, ...row } = posting
  const today = await tradingDay(ctx)
  const added = await ctx.tx
    .insertInto('segments.roomPosting')
    .values({
      ...row,
      allowanceDay: row.allowanceDay ?? today,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDay: today,
      at: ctx.now.toISOString(),
      state: dropped ? 'dropped' : send ? 'waiting' : 'by_hand',
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) return
  if (send && !dropped) await ctx.emit('segments.room_posting_due', { postingId: posting.id })
  await ctx.live('segments', { id: posting.id })
}

export async function chargeRoom(ctx: Ctx, checkId: string, input: z.output<typeof RoomChargeInput>) {
  await requireVenue(ctx, HOTEL)
  // Money the till never sees needs somebody who may give credit.
  await ctx.allow('payments.on_account')
  const system = await systemOf(ctx)
  if (system) {
    const stay = await system.findStay(input.room)
    if (!stay) throw invalid('room_not_occupied', 'Nobody is staying in this room')
  }
  const result = await payFromAccount(ctx, checkId, {
    paymentId: input.paymentId,
    method: 'room_charge',
    amountFils: input.amountFils,
    tipFils: input.tipFils,
    detail: `${input.room} · ${input.guestName}`,
  })
  if (!result.repeated) {
    await oweByHotel(ctx, input.paymentId, checkId, input.amountFils + input.tipFils)
    await addPosting(ctx, {
      id: input.paymentId,
      kind: 'charge',
      room: input.room,
      guestName: input.guestName,
      packageCode: null,
      checkId,
      paymentId: input.paymentId,
      amountFils: input.amountFils + input.tipFils,
    })
    await ctx.audit('segments.room_charged', {
      entity: 'payment',
      entityId: input.paymentId,
      details: { room: input.room, name: input.guestName, amountFils: input.amountFils },
    })
  }
  return { openFils: result.openFils, invoiceId: result.invoiceId }
}

/**
 * The package was paid to the hotel with the room. What it covers is still on this outlet's invoice, with its fees
 * and VAT, and is owed by the hotel.
 */
export async function chargePackage(ctx: Ctx, checkId: string, input: z.output<typeof PackageChargeInput>) {
  await requireVenue(ctx, HOTEL)
  await ctx.lock(`segments.room:${ctx.branch}:${input.room}`)
  const done = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select('amountFils')
    .where('paymentId', '=', input.paymentId)
    .where('kind', '=', 'package')
    .executeTakeFirst()
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  if (done) return { usedFils: done.amountFils, openFils: check.openFils, invoiceId: check.invoiceId }
  // Nothing is taken at the till: the same approval as charging the room.
  await ctx.allow('payments.on_account')
  const { stay, pack } = await lookUp(ctx, input.room)
  if (!stay || !pack) throw invalid('no_package', 'This stay has no package that covers this outlet')
  // A meal belongs to the day it was ordered, also when the bill is settled the next morning.
  const meal = await orderView(ctx, check.orderId)
  const covered = await coveredOf(ctx, check, pack)
  if (covered === 0) throw conflict('package_covers_nothing', 'The package covers nothing on this bill')
  const { useFils } = packageUse({
    perPersonFils: pack.perPersonFils,
    persons: stay.persons,
    children: input.children,
    childFils: pack.childFils,
    usedFils: await usedOn(ctx, input.room, meal.businessDay),
    openFils: check.openFils,
    coveredFils: covered,
    // The limit is for the bill, not for one go at it.
    limitPerBillFils:
      pack.limitPerBillFils == null
        ? null
        : Math.max(0, pack.limitPerBillFils - (await paidByPackage(ctx, checkId))),
  })
  if (useFils === 0) throw conflict('package_used', 'The package is already used up for today')
  const result = await payFromAccount(ctx, checkId, {
    paymentId: input.paymentId,
    method: 'house_account',
    amountFils: useFils,
    tipFils: 0,
    detail: `${pack.code} · ${input.room} · ${stay.guestName}`,
  })
  await oweByHotel(ctx, input.paymentId, checkId, useFils)
  await addPosting(ctx, {
    id: input.paymentId,
    kind: 'package',
    room: input.room,
    guestName: stay.guestName,
    packageCode: pack.code,
    checkId,
    paymentId: input.paymentId,
    amountFils: useFils,
    allowanceDay: meal.businessDay,
  })
  await ctx.audit('segments.package_used', {
    entity: 'payment',
    entityId: input.paymentId,
    details: { room: input.room, code: pack.code, amountFils: useFils },
  })
  return { usedFils: useFils, openFils: result.openFils, invoiceId: result.invoiceId }
}

/** What packages have already paid on one bill. */
async function paidByPackage(ctx: Ctx, checkId: string): Promise<number> {
  const rows = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select('amountFils')
    .where('checkId', '=', checkId)
    .where('kind', '=', 'package')
    .execute()
  return rows.reduce((sum, r) => sum + Number(r.amountFils), 0)
}

export async function listPostings(ctx: Ctx, day: string | undefined): Promise<RoomPosting[]> {
  await requireVenue(ctx, HOTEL)
  const rows = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select(['id', 'kind', 'room', 'guestName', 'amountFils', 'at', 'state', 'reference', 'problem'])
    .select(['businessDay as day', 'checkId'])
    .select((eb) => eb('packageCode', 'is not', null).as('packageBilled'))
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', day ?? (await tradingDay(ctx)))
    .orderBy('at', 'desc')
    .execute()
  const invoices = new Map<string, string | null>()
  for (const id of new Set(rows.map((r) => r.checkId))) {
    invoices.set(id, (await checkForPayment(ctx, id))?.invoiceNumber ?? null)
  }
  return rows.map(({ checkId, ...row }) => ({
    ...row,
    invoiceNumber: invoices.get(checkId) ?? null,
  })) as RoomPosting[]
}

/** Runs after the charge is saved, so the hotel is never charged for something this system then forgot. */
export async function sendPosting(ctx: Ctx, postingId: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('segments.roomPosting')
    .selectAll()
    .where('id', '=', postingId)
    .forUpdate()
    .executeTakeFirst()
  if (row?.state !== 'waiting') return
  const system = await systemOf(ctx.inBranch(row.branchId))
  if (!system) return
  // What was given back before the hotel took the charge comes off it.
  const back = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select('amountFils')
    .where('checkId', '=', row.checkId)
    .where('kind', '=', 'reversal')
    .where('state', '=', 'dropped')
    .execute()
  const owed = row.amountFils - (row.kind === 'charge' ? back.reduce((s, r) => s + r.amountFils, 0) : 0)
  let reference: string | null = null
  let problem: string | null = null
  try {
    const sent = await system.post({
      id: row.id,
      room: row.room,
      guestName: row.guestName,
      amountFils: row.kind === 'reversal' ? -row.amountFils : owed,
      checkNumber: row.checkId,
    })
    reference = sent.reference
  } catch (error) {
    problem = error instanceof Error ? error.message : 'The hotel system did not answer'
  }
  await ctx.tx
    .updateTable('segments.roomPosting')
    .set({ state: problem ? 'failed' : 'sent', reference, problem })
    .where('id', '=', row.id)
    .execute()
  if (problem) {
    await ctx.notify({
      kind: 'segments.posting_failed',
      severity: 'warning',
      permission: 'segments.hotel',
      branchId: row.branchId,
      params: { room: row.room },
      link: '/hotel/rooms',
      dedupeKey: `segments.posting:${row.id}`,
    })
  }
  await ctx.live('segments', { id: row.id, branchId: row.branchId })
}

export async function retryPosting(ctx: Ctx, id: string, input: { byHand: boolean }) {
  await requireVenue(ctx, HOTEL)
  const row = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select(['state', 'packageCode'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Posting')
  if (row.state === 'sent') throw conflict('already_sent', 'The hotel already has this')
  if (row.state === 'dropped') throw conflict('charge_refunded', 'This was given back and is not sent')
  if (row.packageCode !== null) throw conflict('billed_to_hotel', 'This is billed to the hotel, not the room')
  await ctx.tx
    .updateTable('segments.roomPosting')
    .set({ state: input.byHand ? 'by_hand' : 'waiting', problem: null })
    .where('id', '=', id)
    .execute()
  if (!input.byHand) await ctx.emit('segments.room_posting_due', { postingId: id })
  await ctx.audit('segments.posting_retried', { entity: 'room_posting', entityId: id, details: input })
  await ctx.live('segments', { id })
  return { ok: true as const }
}

/** Money given back on a room charge or a package goes back to the room or the allowance. */
export async function onRefund(
  ctx: Ctx,
  refund: { refundId: string; paymentId: string; method: string; amountFils: number; tipFils: number },
): Promise<void> {
  if (refund.method !== 'room_charge' && refund.method !== 'house_account') return
  const original = await ctx.tx
    .selectFrom('segments.roomPosting')
    .selectAll()
    .where('paymentId', '=', refund.paymentId)
    .where('kind', '<>', 'reversal')
    .executeTakeFirst()
  if (!original) return
  // The hotel never took this charge: nothing goes back to it, and once all is given back nothing goes out either.
  const neverTaken = original.kind === 'charge' && original.state === 'failed'
  const at = ctx.inBranch(original.branchId)
  await addPosting(at, {
    id: refund.refundId,
    kind: 'reversal',
    room: original.room,
    guestName: original.guestName,
    packageCode: original.packageCode,
    checkId: original.checkId,
    paymentId: refund.refundId,
    amountFils: refund.amountFils + refund.tipFils,
    dropped: neverTaken,
    // Money given back returns to the allowance it was taken from.
    allowanceDay: original.allowanceDay,
  })
  if (!neverTaken) return
  const back = await ctx.tx
    .selectFrom('segments.roomPosting')
    .select('amountFils')
    .where('checkId', '=', original.checkId)
    .where('kind', '=', 'reversal')
    .where('state', '=', 'dropped')
    .execute()
  if (back.reduce((s, r) => s + r.amountFils, 0) >= original.amountFils) {
    await ctx.tx
      .updateTable('segments.roomPosting')
      .set({ state: 'dropped' })
      .where('id', '=', original.id)
      .execute()
  }
}
