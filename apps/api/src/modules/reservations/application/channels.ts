import { randomBytes } from 'node:crypto'
import type {
  BodyOf,
  BookingChannel,
  ChannelBooking,
  ChannelKind,
  reservationsApi,
} from '@mubinflow/contracts'
import { ChannelAvailability, ChannelBook, ChannelChange, ChannelRef } from '@mubinflow/contracts'
import { addDays, mentionsAllergy, normalisePhone, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { infoOf } from '../../../platform/connectors/connector.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import type { Services } from '../../../platform/services.ts'
import { LEEWAY_SECONDS } from '../domain/channel-signature.ts'
import { bookingSites } from '../infrastructure/booking-sites.ts'
import { type Row, toReservation } from '../infrastructure/mapping.ts'
import { book, change, getRow, lockBook, setStatus } from './booking.ts'
import { today } from './floor.ts'
import { freeTimes, limitPerPhone, manageLink, moveByGuest, mustBeOffered } from './public.ts'

// ---------------------------------------------------------------- set up by the venue

const practiceAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'
const addressOf = (ctx: Ctx, id: string) => `${ctx.services.guestUrl()}/api/reservations/channel/${id}`

export async function listChannels(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('reservations.channel')
    .select(['id', 'name', 'kind', 'enabled'])
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .orderBy('id')
    .execute()
  return {
    channels: rows.map(
      (r): BookingChannel => ({ ...r, kind: r.kind as ChannelKind, address: addressOf(ctx, r.id) }),
    ),
    practiceAvailable: practiceAvailable(ctx),
    sites: bookingSites.map(infoOf),
  }
}

const newSecret = async (ctx: Ctx) => {
  const secret = randomBytes(32).toString('base64url')
  return { secret, secretSealed: await ctx.seal(secret) }
}

async function channelRow(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('reservations.channel')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Booking channel')
  return row
}

export async function saveChannel(
  ctx: Ctx,
  id: string,
  input: BodyOf<typeof reservationsApi.saveChannel>,
): Promise<{ secret: string | null }> {
  if (input.kind === 'practice' && !practiceAvailable(ctx)) {
    throw invalid('practice_channel_off', 'The practice channel is not available on a live system')
  }
  await ctx.lock(`reservations.channel:${id}`)
  const before = await ctx.tx
    .selectFrom('reservations.channel')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (before && before.branchId !== ctx.branch) throw notFound('Booking channel')
  let shown: string | null = null
  if (before) {
    await ctx.tx.updateTable('reservations.channel').set(input).where('id', '=', id).execute()
  } else {
    const { secret, secretSealed } = await newSecret(ctx)
    shown = secret
    await ctx.tx
      .insertInto('reservations.channel')
      .values({ id, companyId: ctx.companyId, branchId: ctx.branch, secretSealed, ...input })
      .execute()
  }
  await ctx.audit('reservations.channel_saved', {
    entity: 'booking_channel',
    entityId: id,
    details: { ...input },
  })
  await ctx.live('reservations')
  return { secret: shown }
}

export async function replaceChannelSecret(ctx: Ctx, id: string): Promise<{ secret: string }> {
  await channelRow(ctx, id)
  const { secret, secretSealed } = await newSecret(ctx)
  await ctx.tx.updateTable('reservations.channel').set({ secretSealed }).where('id', '=', id).execute()
  await ctx.audit('reservations.channel_secret_replaced', { entity: 'booking_channel', entityId: id })
  return { secret }
}

// ---------------------------------------------------------------- what a channel may ask

export interface Channel {
  id: string
  name: string
}

const localClock = (iso: string) =>
  new Date(Date.parse(iso) + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16)

async function answer(ctx: Ctx, row: Row): Promise<ChannelBooking> {
  return {
    ref: row.channelRef ?? '',
    status: row.status as ChannelBooking['status'],
    date: row.businessDay,
    time: localClock(row.startsAt),
    at: row.startsAt,
    partySize: row.partySize,
    manageUrl: await manageLink(ctx, row.id),
  }
}

const findByRef = (ctx: Ctx, channel: Channel, ref: string) =>
  ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('channelId', '=', channel.id)
    .where('channelRef', '=', ref)
    .forUpdate()
    .executeTakeFirst()

/** A channel only ever reaches the bookings it made itself. */
async function theirs(ctx: Ctx, channel: Channel, ref: string): Promise<Row> {
  await lockBook(ctx)
  const row = await findByRef(ctx, channel, ref)
  if (!row) throw notFound('Reservation')
  return row
}

export async function channelBook(ctx: Ctx, channel: Channel, input: ChannelBook): Promise<ChannelBooking> {
  await lockBook(ctx)
  // The same reference again is the same booking, however often the partner retries.
  const before = await findByRef(ctx, channel, input.ref)
  if (before) return answer(ctx, before)
  await mustBeOffered(ctx, input.date, input.time, input.partySize)
  const phone = normalisePhone(input.phone) ?? input.phone
  await limitPerPhone(ctx, phone, 'partner')
  const made = await book(
    ctx,
    {
      date: input.date,
      time: input.time,
      partySize: input.partySize,
      name: input.name,
      phone,
      language: input.language,
      notes: input.notes,
      allergies: input.allergies,
      allergyConsent: input.allergyConsent,
      source: 'partner',
      highChairs: 0,
      needs: [],
      seating: 'any',
      smoking: false,
      marketingConsent: false,
    },
    { channel: { ...channel, ref: input.ref } },
  )
  // Words about an allergy are for a person to read, as with a booking made by chat.
  if (input.notes && mentionsAllergy(input.notes)) {
    await ctx.notify({
      kind: 'reservations.allergy_to_check',
      severity: 'warning',
      permission: 'reservations.manage',
      params: { name: input.name, channel: channel.name, note: input.notes },
      link: `/host?date=${input.date}`,
      dedupeKey: `reservations.allergy_to_check:${made.id}`,
    })
  }
  return answer(ctx, await getRow(ctx, made.id))
}

const OPERATIONS = {
  availability: async (ctx: Ctx, _channel: Channel, body: unknown) => {
    const { date, partySize } = ChannelAvailability.parse(body)
    return { times: await freeTimes(ctx, date, partySize) }
  },
  book: (ctx: Ctx, channel: Channel, body: unknown) => channelBook(ctx, channel, ChannelBook.parse(body)),
  change: async (ctx: Ctx, channel: Channel, body: unknown) => {
    const input = ChannelChange.parse(body)
    const row = await theirs(ctx, channel, input.ref)
    await moveByGuest(ctx, row, input)
    if (input.allergies)
      await change(ctx, row.id, { allergies: input.allergies, allergyConsent: input.allergyConsent })
    return answer(ctx, await getRow(ctx, row.id))
  },
  cancel: async (ctx: Ctx, channel: Channel, body: unknown) => {
    const row = await theirs(ctx, channel, ChannelRef.parse(body).ref)
    // A cancellation is always taken while the table is still held: refusing it would keep a table for nobody. Whether
    // a late one costs a fee follows the venue's deposit rule, as for any other booking.
    if (row.status !== 'cancelled') {
      if (row.status !== 'booked') throw conflict('reservation_over', 'This reservation is over')
      await setStatus(ctx, row.id, { action: 'cancel' })
    }
    return answer(ctx, await getRow(ctx, row.id))
  },
  status: async (ctx: Ctx, channel: Channel, body: unknown) =>
    answer(ctx, await theirs(ctx, channel, ChannelRef.parse(body).ref)),
}

export type ChannelOperation = keyof typeof OPERATIONS
export const isOperation = (name: string): name is ChannelOperation => Object.hasOwn(OPERATIONS, name)
/** Marks one signed message as taken. False when it was taken before. */
async function claim(ctx: Ctx, channel: Channel, signature: string): Promise<boolean> {
  await ctx.tx
    .deleteFrom('reservations.channelCall')
    .where('channelId', '=', channel.id)
    .where('expiresAt', '<', ctx.now.toISOString())
    .execute()
  const taken = await ctx.tx
    .insertInto('reservations.channelCall')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      channelId: channel.id,
      signatureHash: hashToken(signature.toLowerCase()),
      // Longer than a signature is believed: the caller's clock may run ahead by as much as behind.
      expiresAt: new Date(ctx.now.getTime() + 2 * LEEWAY_SECONDS * 1_000).toISOString(),
    })
    .onConflict((c) => c.columns(['channelId', 'signatureHash']).doNothing())
    .returning('id')
    .executeTakeFirst()
  return taken !== undefined
}

/**
 * Does what a signed message asks. A change counts once: somebody who sends a copy of it again is told how the booking
 * stands and moves nothing, or a change made since would be undone. Booking is once by the partner's reference and
 * cancelling once by itself.
 */
export async function perform(
  services: Services,
  channel: FoundChannel,
  operation: ChannelOperation,
  body: unknown,
  signature: string,
): Promise<unknown> {
  const run = () =>
    asChannel(services, channel, async (ctx) => {
      if (operation === 'change' && !(await claim(ctx, channel, signature))) {
        return OPERATIONS.status(ctx, channel, { ref: ChannelChange.parse(body).ref })
      }
      return OPERATIONS[operation](ctx, channel, body)
    })
  try {
    return await run()
  } catch (error) {
    // A change that was refused is spent too: sent again later it must not go through behind the partner's back.
    if (operation === 'change') await asChannel(services, channel, (ctx) => claim(ctx, channel, signature))
    throw error
  }
}

// ---------------------------------------------------------------- reaching a channel from outside

export interface FoundChannel extends Channel {
  companyId: string
  branchId: string
  kind: ChannelKind
  secretSealed: string
  closingHour: number | null
}

/** The channel an address names, switched on. A practice one does not exist on a live system. */
export async function findChannel(services: Services, id: string): Promise<FoundChannel | null> {
  const row = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('reservations.channel as c')
      .innerJoin('identity.branch as b', 'b.id', 'c.branchId')
      .select(['c.id', 'c.name', 'c.kind', 'c.companyId', 'c.branchId', 'c.secretSealed', 'b.closingHour'])
      .where('c.id', '=', id)
      .where('c.enabled', '=', true)
      .executeTakeFirst(),
  )
  if (!row || (row.kind === 'practice' && services.config.env === 'production')) return null
  return { ...row, kind: row.kind as ChannelKind }
}

export const asChannel = <T>(services: Services, channel: FoundChannel, work: (ctx: Ctx) => Promise<T>) =>
  runAs(
    services,
    {
      companyId: channel.companyId,
      branchId: channel.branchId,
      actor: { ...SYSTEM_ACTOR, kind: 'guest', name: channel.name },
    },
    work,
  )

/** Books the first free table from tomorrow, the way the practice partner would. */
export async function practiceBooking(ctx: Ctx, id: string) {
  const row = await channelRow(ctx, id)
  if (row.kind !== 'practice' || !row.enabled || !practiceAvailable(ctx)) {
    throw invalid('practice_channel_off', 'The practice channel is not available on a live system')
  }
  const first = await today(ctx)
  for (let day = 1; day <= 7; day += 1) {
    const date = addDays(first, day)
    const [slot] = await freeTimes(ctx, date, 2).catch(() => [])
    if (!slot) continue
    const ref = `practice-${ctx.newId()}`
    await channelBook(
      ctx,
      { id: row.id, name: row.name },
      {
        ref,
        date,
        time: slot.time,
        partySize: 2,
        name: 'Practice guest',
        phone: '+971500000000',
        language: 'en',
        allergies: [],
      },
    )
    const made = await findByRef(ctx, row, ref)
    if (made) return toReservation(made)
  }
  throw conflict('no_table_free', 'No table is free for this party at this time')
}
