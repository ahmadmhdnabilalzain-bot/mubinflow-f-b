import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { branchesRunHere, runsThisBranch } from '../../../platform/responsibility.ts'
import { guestForOrder } from '../../guests/index.ts'
import { withBookingNotes } from '../domain/booking-notes.ts'
import { attachGuest, cancelOrder, openOrder } from './orders.ts'

/** A booked party sat down: their tables get an order with the guest and the number of people. */
export async function openForReservation(
  ctx: Ctx,
  booking: EventPayload<'reservations.arrived'>,
): Promise<void> {
  if (!ctx.branchId || booking.tableIds.length === 0 || !(await runsThisBranch(ctx))) return
  await ctx.lock(`ordering.reservation:${booking.reservationId}`)
  const done = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'status'])
    .where('reservationId', '=', booking.reservationId)
    .executeTakeFirst()
  // Seated twice: the order is there, and may only not have heard what the booking says now.
  if (done && done.status !== 'cancelled') return addBookingNotes(ctx, done.id, booking)
  // One closed because the party was not seated after all lets go of the booking, so that a new one can be opened.
  if (done) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ reservationId: null })
      .where('id', '=', done.id)
      .execute()
  }
  const seated = await openOrder(
    ctx,
    {
      channel: 'waiter',
      tableIds: booking.tableIds,
      covers: booking.partySize || null,
      customerName: booking.name,
      guestId: booking.guestId,
      reservationId: booking.reservationId,
    },
    { trainingId: booking.trainingId },
  ).catch((error: unknown) => {
    // On a stopped account the party is seated all the same; there is just no order to open for it. The same
    // for somebody practising on a table where real guests sit: practice never touches their order.
    if (error instanceof AppError && ['selling_stopped', 'practice_table_real'].includes(error.code)) {
      return null
    }
    throw error
  })
  if (!seated) return
  const { order, opened } = seated
  const end = booking.durationMinutes ? Date.parse(booking.at) + booking.durationMinutes * 60_000 : 0
  // A party that comes after its time was up is not told to leave at once.
  if (end > ctx.now.getTime()) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ leaveBy: new Date(end).toISOString() })
      .where('id', '=', order.id)
      .execute()
    await ctx.live('ordering', { id: order.id })
  }
  // Somebody seated them first: the booking is added to that order.
  if (!opened) {
    if (booking.guestId) await attachGuest(ctx, order, booking.guestId)
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        covers: order.covers ?? (booking.partySize || null),
        customerName: order.customerName ?? booking.name,
        ...(order.reservationId ? {} : { reservationId: booking.reservationId }),
      })
      .where('id', '=', order.id)
      .execute()
  }
  await addBookingNotes(ctx, order.id, booking)
}

/** Puts the booking's allergies and note on the party's open order, and with them on its tickets and paper. */
async function addBookingNotes(
  ctx: Ctx,
  orderId: string,
  booking: {
    allergies?: readonly string[] | undefined
    notes?: string | null | undefined
    occasion?: string | null | undefined
  },
): Promise<void> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['number', 'allergies', 'note'])
    .where('id', '=', orderId)
    .where('status', '=', 'open')
    .forUpdate()
    .executeTakeFirst()
  if (!order) return
  const next = withBookingNotes(order, booking)
  await ctx.tx.updateTable('ordering.guestOrder').set(next).where('id', '=', orderId).execute()
  if (next.allergies.length > order.allergies.length) {
    await ctx.audit('ordering.allergies_set', {
      entity: 'order',
      entityId: orderId,
      details: { number: order.number, allergens: next.allergies },
    })
  }
  await ctx.live('ordering', { id: orderId })
}

/** The booking of a party that already sits here was written on. */
export async function noteBooking(ctx: Ctx, booking: EventPayload<'reservations.noted'>): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('reservationId', '=', booking.reservationId)
    .where('status', '=', 'open')
    .executeTakeFirst()
  if (order) await addBookingNotes(ctx, order.id, booking)
}

/**
 * The host says the party is gone. An order with nothing on it would keep their table taken, so it is closed.
 * One with anything ordered stays until it is paid or cancelled.
 */
export async function dropEmptyOrder(ctx: Ctx, booking: EventPayload<'reservations.left'>): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('reservationId', '=', booking.reservationId)
    .where('status', '=', 'open')
    .forUpdate()
    .executeTakeFirst()
  if (!order) return
  const line = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('id')
    .where('orderId', '=', order.id)
    .where('state', '!=', 'removed')
    .executeTakeFirst()
  if (!line) await cancelOrder(ctx, order.id, { reason: 'Left without ordering', made: false })
}

// Only the server in charge of a branch changes its orders. Another one does the same when it hears of it.

export async function moveGuest(ctx: Ctx, fromId: string, intoId: string): Promise<void> {
  const branches = await branchesRunHere(ctx)
  if (branches.length === 0) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: intoId })
    .where('guestId', '=', fromId)
    .where('branchId', 'in', branches)
    .execute()
}

/** "Layla: no salt" without "Layla: ". */
const unsigned = (note: string | null, names: readonly string[]) =>
  note
    ?.split('\n')
    .map((line) => {
      const name = names.find((n) => line.startsWith(`${n}: `))
      return name ? line.slice(name.length + 2) : line
    })
    .join('\n') ?? null

/**
 * Takes a person off their orders. While the food is still being made the allergens stay, as nobody's: the
 * kitchen must not lose the warning. Finished orders lose them too.
 */
export async function forgetGuest(ctx: Ctx, guestId: string): Promise<void> {
  const branches = await branchesRunHere(ctx)
  if (branches.length === 0) return
  // Their name and number are taken off the phones they ordered from too.
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({ guestId: null, name: null, phoneHash: null, phoneSealed: null, phoneSentTo: [] })
    .where('guestId', '=', guestId)
    .where('branchId', 'in', branches)
    .execute()
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('guestId', '=', guestId)
    .where('branchId', 'in', branches)
    .orderBy('id')
    .forUpdate()
    .execute()
  const profile = orders.length > 0 ? await guestForOrder(ctx, guestId) : null
  for (const order of orders) {
    const open = order.status === 'open'
    const names = order.signedBy
    const conflicts = open
      ? await ctx.tx
          .selectFrom('ordering.orderLine')
          .select('allergyConflicts')
          .where('orderId', '=', order.id)
          .execute()
      : []
    const allergies = open
      ? [
          ...new Set([
            ...order.allergies,
            ...(profile?.allergies.map((a) => a.allergen) ?? []),
            ...conflicts.flatMap((l) => l.allergyConflicts),
          ]),
        ]
      : []
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        guestId: null,
        customerName: null,
        phone: null,
        address: null,
        car: null,
        allergies,
        note: open ? unsigned(order.note, names) : null,
        signedBy: [],
      })
      .where('id', '=', order.id)
      .execute()
    if (names.length > 0) {
      await ctx.tx
        .updateTable('ordering.orderLine')
        .set({ addedBy: 'Guest' })
        .where('orderId', '=', order.id)
        .where('addedBy', 'in', names)
        .execute()
    }
    if (!open) {
      await ctx.tx
        .updateTable('ordering.orderLine')
        .set({ allergyConflicts: [] })
        .where('orderId', '=', order.id)
        .execute()
    }
    await ctx.inBranch(order.branchId).live('ordering', { id: order.id })
  }
}
