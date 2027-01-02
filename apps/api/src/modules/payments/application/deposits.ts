import type { Deposit, PaymentMethod } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { openDrawer } from '../../devices/index.ts'
import { closedBills } from '../../ordering/index.ts'
import { bookMoney, findPayment } from './money.ts'
import { myShift, requireShift } from './shift.ts'

export const lockDeposit = (ctx: Ctx, depositId: string) => ctx.lock(`payments.deposit:${depositId}`)

export interface DepositLeft {
  id: string
  method: string
  leftFils: number
  takenAt: string
  detail: string | null
  referenceId: string
  guestId: string | null
}

/**
 * Deposits with money not yet used: what was taken, less what paid a bill (unless that was refunded again) and
 * less what was given back.
 */
export async function openDeposits(ctx: Ctx, depositId?: string): Promise<DepositLeft[]> {
  const { rows } = await sql<DepositLeft>`
    select * from (
      select d.id, d.method, d.taken_at, d.detail, d.reference_id, d.guest_id,
        (d.amount_fils
          - coalesce((select sum(u.amount_fils) from payments.payment u
              where u.method = 'deposit' and u.value_account_id = d.id), 0)
          + coalesce((select sum(r.amount_fils) from payments.refund r
              join payments.payment u on u.id = r.payment_id
              where u.method = 'deposit' and u.value_account_id = d.id), 0)
          - coalesce((select sum(r.amount_fils) from payments.refund r where r.payment_id = d.id), 0)
        )::int as left_fils
      from payments.payment d
      where d.purpose = 'deposit' and d.branch_id = ${ctx.branch}
        ${depositId ? sql`and d.id = ${depositId}` : sql``}
    ) x
    where left_fils > 0
    order by taken_at desc
  `.execute(ctx.tx)
  return rows
}

type DepositReferences = (ctx: Ctx, orderId: string) => Promise<readonly string[]>

const referrers = new Map<string, DepositReferences>()

/**
 * A module that takes deposits for something of its own, such as a table for a night, says here which of its
 * references belong to an order, so that the order's bill offers those deposits first.
 */
export function referToDeposits(name: string, references: DepositReferences): void {
  referrers.set(name, references)
}

export const referencesOf = async (ctx: Ctx, orderId: string): Promise<string[]> =>
  (await Promise.all([...referrers.values()].map((find) => find(ctx, orderId)))).flat()

/** What is still held for one order, under its own number or under something another module took it for. */
export async function depositLeftFor(ctx: Ctx, orderId: string): Promise<number> {
  const own = new Set([orderId, ...(await referencesOf(ctx, orderId))])
  const held = (await openDeposits(ctx)).filter((d) => own.has(d.referenceId))
  return held.reduce((sum, d) => sum + d.leftFils, 0)
}

export interface DepositAnswer {
  useOnBill: boolean
  choice: 'keep' | 'give_back'
}

/** The last thing said about each of these deposits, for one order or, without one, for any. */
async function answersFor(
  ctx: Ctx,
  depositIds: readonly string[],
  orderId?: string,
): Promise<Map<string, DepositAnswer>> {
  if (depositIds.length === 0) return new Map()
  let query = ctx.tx
    .selectFrom('payments.depositAnswer')
    .select(['depositId', 'useOnBill', 'choice'])
    .where('depositId', 'in', [...depositIds])
    .orderBy('at')
    .orderBy('id')
  if (orderId) query = query.where('orderId', '=', orderId)
  const rows = await query.execute()
  return new Map(
    rows.map((r) => [r.depositId, { useOnBill: r.useOnBill, choice: r.choice as DepositAnswer['choice'] }]),
  )
}

export const answersOf = (ctx: Ctx, orderId: string, depositIds: readonly string[]) =>
  answersFor(ctx, depositIds, orderId)

/** The deposits held for one order, each with what was last said about it. */
export async function orderDeposits(
  ctx: Ctx,
  orderId: string,
): Promise<(DepositLeft & { answer: DepositAnswer | null })[]> {
  const own = new Set([orderId, ...(await referencesOf(ctx, orderId))])
  const held = (await openDeposits(ctx)).filter((d) => own.has(d.referenceId))
  const answers = await answersFor(
    ctx,
    held.map((d) => d.id),
    orderId,
  )
  // Oldest first: that one is used first.
  return held.reverse().map((d) => ({ ...d, answer: answers.get(d.id) ?? null }))
}

/** Writes down what happens to the deposits held for an order. */
export async function answerDeposits(
  ctx: Ctx,
  orderId: string,
  input: { useOnBill: boolean; choice: 'keep' | 'give_back'; reason: string },
  only?: readonly string[],
): Promise<void> {
  const held = (await orderDeposits(ctx, orderId)).filter((d) => !only || only.includes(d.id))
  for (const deposit of held) {
    await lockDeposit(ctx, deposit.id)
    await ctx.tx
      .insertInto('payments.depositAnswer')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId,
        depositId: deposit.id,
        useOnBill: input.useOnBill,
        choice: input.choice,
        reason: input.reason,
        byName: ctx.actor.kind === 'user' ? ctx.actor.name : null,
        at: ctx.now.toISOString(),
      })
      .execute()
    await ctx.audit('payments.deposit_answered', {
      entity: 'payment',
      entityId: deposit.id,
      details: { amountFils: deposit.leftFils, choice: input.choice, reason: input.reason },
    })
  }
  if (held.length > 0) await ctx.live('payments', { id: orderId })
}

/** An order is not closed while money taken for it has nobody's word about what happens to it. */
export async function assertDepositAnswered(
  ctx: Ctx,
  orderId: string,
  /** Only what was taken under the order's own number: a booking's money stays with the booking. */
  { orderOnly = false } = {},
): Promise<void> {
  const held = await orderDeposits(ctx, orderId)
  if (held.some((d) => !d.answer && (!orderOnly || d.referenceId === orderId))) {
    throw conflict('deposit_unanswered', 'Say what happens to the deposit held for this order first')
  }
}

/** What was taken under the order's own number and nobody has answered for. */
export async function depositUnansweredFils(ctx: Ctx, orderId: string): Promise<number> {
  return (await orderDeposits(ctx, orderId))
    .filter((d) => !d.answer && d.referenceId === orderId)
    .reduce((sum, d) => sum + d.leftFils, 0)
}

/** What of a deposit the bill of this order takes off by itself. */
export async function heldForBill(ctx: Ctx, orderId: string): Promise<number> {
  return (await orderDeposits(ctx, orderId))
    .filter((d) => d.answer?.useOnBill !== false)
    .reduce((sum, d) => sum + d.leftFils, 0)
}

type DepositSubjects = (
  ctx: Ctx,
  referenceIds: readonly string[],
) => Promise<ReadonlyMap<string, { who: string; forAt: string }>>

const describers = new Map<string, DepositSubjects>()

/** A module that takes deposits says here whose a reference is and for when, for whoever looks at the list. */
export function describeDeposits(name: string, subjects: DepositSubjects): void {
  describers.set(name, subjects)
}

/**
 * The deposits as staff see them: whose they are, and which are left over from a bill that is paid, whether it was
 * used on it or forgotten.
 */
export async function depositList(
  ctx: Ctx,
  open: readonly DepositLeft[],
  about: Parameters<typeof depositView>[1] = {},
): Promise<Deposit[]> {
  if (open.length === 0) return []
  const references = open.flatMap((d) => (d.referenceId ? [d.referenceId] : []))
  const subjects = new Map(
    (await Promise.all([...describers.values()].map((find) => find(ctx, references)))).flatMap((m) => [...m]),
  )
  const uses = await ctx.tx
    .selectFrom('payments.payment')
    .select(['valueAccountId', 'orderId'])
    .where('method', '=', 'deposit')
    .where(
      'valueAccountId',
      'in',
      open.map((d) => d.id),
    )
    .execute()
  const billsOf = (d: DepositLeft) => [
    ...(d.referenceId ? [d.referenceId] : []),
    ...uses.flatMap((u) => (u.valueAccountId === d.id && u.orderId ? [u.orderId] : [])),
  ]
  const closed = await closedBills(ctx, open.flatMap(billsOf))
  const answers = await answersFor(
    ctx,
    open.map((d) => d.id),
  )
  return open.map((d) => {
    // What was said at the till beats what the state of the bill suggests.
    const said = answers.get(d.id)
    return {
      ...depositView(d, about),
      ...subjects.get(d.referenceId ?? ''),
      toReturn: said ? said.choice === 'give_back' : billsOf(d).some((id) => closed.has(id)),
      returnAsked: said?.choice === 'give_back',
    }
  })
}

export const depositsToReturn = async (ctx: Ctx): Promise<number> =>
  (await depositList(ctx, await openDeposits(ctx))).filter((d) => d.toReturn).length

export const depositView = (
  d: DepositLeft,
  about: {
    reservationId?: string | null
    orderId?: string | null
    guestId?: string | null
    references?: readonly string[]
  } = {},
): Deposit => ({
  id: d.id,
  leftFils: d.leftFils,
  takenAt: d.takenAt,
  method: d.method as PaymentMethod,
  detail: d.detail,
  who: null,
  forAt: null,
  toReturn: false,
  returnAsked: false,
  own: false,
  setAside: null,
  matches:
    (d.referenceId !== null && (d.referenceId === about.reservationId || d.referenceId === about.orderId)) ||
    (d.guestId !== null && d.guestId === about.guestId) ||
    (about.references?.includes(d.referenceId) ?? false),
})

export async function takeDeposit(
  ctx: Ctx,
  input: {
    paymentId: string
    method: 'cash' | 'card' | 'bank_transfer'
    amountFils: number
    detail: string
    reservationId?: string | null | undefined
    /** The order it is held for. */
    orderId?: string | undefined
    guestId?: string | null | undefined
  },
): Promise<void> {
  await ctx.lock(`payments.deposit:${input.paymentId}`)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.purpose === 'deposit' && before.amountFils === input.amountFils) return
    throw invalid('payment_reused', 'This payment number was used for something else')
  }
  // A transfer is money the till never sees.
  if (input.method === 'bank_transfer') await ctx.allow('payments.on_account')
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  await bookMoney(ctx, {
    paymentId: input.paymentId,
    purpose: 'deposit',
    method: input.method,
    amountFils: input.amountFils,
    tipFils: 0,
    booking: !!input.reservationId && !input.orderId,
    referenceId: input.orderId ?? input.reservationId ?? input.guestId ?? null,
    guestId: input.guestId ?? null,
    staffId: ctx.actor.id,
    shiftId: shift?.id ?? null,
    detail: input.detail,
  })
  await ctx.audit('payments.deposit_taken', {
    entity: 'payment',
    entityId: input.paymentId,
    details: { amountFils: input.amountFils, method: input.method, name: input.detail },
  })
  if (input.method === 'cash') await openDrawer(ctx, { reason: 'deposit', key: input.paymentId })
}
