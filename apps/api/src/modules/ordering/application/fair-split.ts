import type { BodyOf, FairPlan, FairSplit, fairSplitApi } from '@mubinflow/contracts'
import { type FairPerson, fairShares } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { lockCheck } from './checks.ts'
import { type CheckState, type OrderRow, type OrderState, saleLine } from './state.ts'

/**
 * Who pays what of one bill. The bill itself is not touched: each person's share is a part payment of it, and who
 * has paid is read from the payments of the check that were said to be theirs.
 */

/** Who the till takes to be at a table nobody has described: its guests, all adults who do not drink. */
const GUESTS = 2

const linesOf = (state: OrderState, check: CheckState) => {
  const byId = new Map(state.lines.map((l) => [l.id, l]))
  return check.shares.flatMap((share) => {
    const line = byId.get(share.lineId)
    if (!line) return []
    const sold = saleLine(line, share)
    return [
      {
        lineId: sold.lineId,
        name: sold.name,
        nameAr: sold.nameAr,
        qty: sold.qty,
        amountFils: sold.amountFils,
        alcohol: sold.type === 'alcohol',
      },
    ]
  })
}

const savedPlan = async (ctx: Ctx, checkId: string) => {
  const row = await ctx.tx
    .selectFrom('ordering.fairSplit')
    .select(['id', 'plan'])
    .where('branchId', '=', ctx.branch)
    .where('checkId', '=', checkId)
    .executeTakeFirst()
  return row ? { id: row.id, plan: row.plan as FairPlan } : null
}

/** What each person has paid of the check, less what was given back of it. */
async function paidByPerson(ctx: Ctx, checkId: string): Promise<Record<string, number>> {
  const theirs = await ctx.tx
    .selectFrom('ordering.fairPayment')
    .select(['paymentId', 'personId'])
    .where('checkId', '=', checkId)
    .execute()
  const money = await ctx.tx
    .selectFrom('ordering.checkPayment')
    .select(['paymentId', 'returnsPaymentId', 'amountFils'])
    .where('checkId', '=', checkId)
    .execute()
  const person = new Map(theirs.map((p) => [p.paymentId, p.personId]))
  const paid: Record<string, number> = {}
  for (const m of money) {
    const id = person.get(m.returnsPaymentId ?? m.paymentId)
    // A return is written with the amount below zero.
    if (id) paid[id] = (paid[id] ?? 0) + m.amountFils
  }
  return paid
}

/** The people of a saved plan who are gone keep what they paid: it counts for the table, not for a person. */
async function view(ctx: Ctx, order: OrderRow, state: OrderState, check: CheckState): Promise<FairSplit> {
  const saved = await savedPlan(ctx, check.row.id)
  const plan: FairPlan = saved?.plan ?? {
    people: Array.from(
      { length: Math.min(30, Math.max(GUESTS, order.covers ?? GUESTS)) },
      (): FairPerson & { name: string } => ({ id: ctx.newId(), name: '', child: false, drinks: false }),
    ),
    sharing: {},
  }
  const lines = linesOf(state, check)
  return {
    saved: saved !== null,
    plan,
    lines,
    shares: fairShares({
      lines: lines.map((l) => ({ id: l.lineId, amountFils: l.amountFils, alcohol: l.alcohol })),
      people: plan.people,
      sharing: plan.sharing,
      totalFils: check.totals.totalFils,
      paid: await paidByPerson(ctx, check.row.id),
      openFils: check.openFils,
    }),
    totalFils: check.totals.totalFils,
    openFils: check.openFils,
  }
}

export async function fairSplit(ctx: Ctx, checkId: string, use: 'read' | 'write' = 'read') {
  const { order, state, check } = await lockCheck(ctx, checkId, use)
  return view(ctx, order, state, check)
}

export async function saveFairSplit(
  ctx: Ctx,
  checkId: string,
  plan: BodyOf<typeof fairSplitApi.save>,
): Promise<FairSplit> {
  const { order, state, check } = await lockCheck(ctx, checkId)
  if (check.row.status === 'paid') throw conflict('check_paid', 'This check is already paid')
  const saved = await savedPlan(ctx, checkId)
  if (saved) {
    await ctx.tx
      .updateTable('ordering.fairSplit')
      .set({ plan: json(plan) })
      .where('id', '=', saved.id)
      .execute()
  } else {
    await ctx.tx
      .insertInto('ordering.fairSplit')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        checkId,
        plan: json(plan),
      })
      .execute()
  }
  await ctx.live('ordering', { id: order.id })
  return view(ctx, order, state, check)
}

/** Whose share a payment is. Said before the money, and it counts once the money is on the check. */
export async function whoseShare(
  ctx: Ctx,
  checkId: string,
  input: { personId: string; paymentId: string },
): Promise<void> {
  await lockCheck(ctx, checkId)
  const saved = await savedPlan(ctx, checkId)
  if (!saved?.plan.people.some((p) => p.id === input.personId)) {
    throw invalid('split_changed', 'The split was changed. Look at it once more')
  }
  await ctx.tx
    .insertInto('ordering.fairPayment')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, checkId, ...input })
    .onConflict((c) =>
      c.columns(['branchId', 'paymentId']).doUpdateSet({ personId: input.personId, checkId }),
    )
    .execute()
}

/** What one person of the saved split still pays. */
export async function dueOf(ctx: Ctx, checkId: string, personId: string): Promise<number> {
  const split = await fairSplit(ctx, checkId, 'write')
  const due = split.saved ? split.shares.find((s) => s.id === personId)?.dueFils : undefined
  if (due === undefined) throw invalid('split_changed', 'The split was changed. Look at it once more')
  if (due === 0) throw conflict('share_paid', 'This share is already paid')
  return due
}
