/**
 * Trays and pots that must come home: who has them, since when, and the deposit held. The money itself is a deposit
 * in payments, so the drawer and the books need nothing of their own.
 */
import type {
  ContainerBoard,
  ContainerInput,
  ContainerLendInput,
  ContainerReturnInput,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { openDeposits, refundDeposit, takeDeposit } from '../../payments/index.ts'

const lockContainers = (ctx: Ctx) => ctx.lock(`segments.containers:${ctx.branch}`)

async function loansOfBranch(ctx: Ctx) {
  const loans = await ctx.tx
    .selectFrom('segments.containerLoan as l')
    .innerJoin('segments.container as c', 'c.id', 'l.containerId')
    .leftJoin('segments.containerReturn as r', 'r.loanId', 'l.id')
    .select((eb) => [
      'l.id',
      'l.containerId',
      'l.qty',
      'l.holderName',
      'l.holderPhone',
      'l.note',
      'l.outAt',
      'l.outByName',
      'l.dueOn',
      'l.depositPaymentId',
      'c.name',
      'c.nameAr',
      eb.fn.coalesce(eb.fn.sum<string>('r.back'), eb.lit(0)).as('back'),
      eb.fn.coalesce(eb.fn.sum<string>('r.lost'), eb.lit(0)).as('lost'),
    ])
    .where('l.branchId', '=', ctx.branch)
    .groupBy(['l.id', 'c.id'])
    .orderBy('l.outAt')
    .execute()
  return loans.map((l) => ({
    ...l,
    lost: Number(l.lost),
    // Two servers can each take the same one back while apart.
    outstanding: Math.max(0, l.qty - Number(l.back) - Number(l.lost)),
  }))
}

const containersOfBranch = (ctx: Ctx) =>
  ctx.tx.selectFrom('segments.container').selectAll().where('branchId', '=', ctx.branch)

export async function board(ctx: Ctx): Promise<ContainerBoard> {
  const today = localDate(ctx.now)
  const loans = await loansOfBranch(ctx)
  const held = new Map((await openDeposits(ctx)).map((d) => [d.id, d.leftFils]))
  const containers = await containersOfBranch(ctx).where('archived', '=', false).orderBy('name').execute()
  return {
    containers: containers.map((c) => ({
      id: c.id,
      name: c.name,
      nameAr: c.nameAr,
      depositFils: c.depositFils,
      owned: c.owned,
      out: loans.filter((l) => l.containerId === c.id).reduce((s, l) => s + l.outstanding + l.lost, 0),
    })),
    loans: loans
      .map((l) => ({
        id: l.id,
        containerId: l.containerId,
        name: l.name,
        nameAr: l.nameAr,
        holderName: l.holderName,
        holderPhone: l.holderPhone,
        note: l.note,
        outAt: l.outAt,
        outByName: l.outByName,
        dueOn: l.dueOn,
        overdue: l.outstanding > 0 && l.dueOn !== null && l.dueOn < today,
        qty: l.qty,
        outstanding: l.outstanding,
        lost: l.lost,
        heldFils: (l.depositPaymentId && held.get(l.depositPaymentId)) || 0,
      }))
      .filter((l) => l.outstanding > 0 || l.heldFils > 0),
  }
}

/** Who the loan is with and what is held for it, for whoever is asked to approve giving it back. */
export async function heldFor(ctx: Ctx, loanId: string) {
  const loan = await ctx.tx
    .selectFrom('segments.containerLoan')
    .select(['holderName', 'depositPaymentId'])
    .where('id', '=', loanId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!loan?.depositPaymentId) return null
  const [deposit] = await openDeposits(ctx, loan.depositPaymentId)
  return { name: loan.holderName, amountFils: deposit?.leftFils ?? 0 }
}

export async function saveContainer(ctx: Ctx, id: string, input: z.output<typeof ContainerInput>) {
  await lockContainers(ctx)
  const values = {
    name: input.name,
    nameAr: input.nameAr || null,
    depositFils: input.depositFils,
    owned: input.owned,
    archived: input.archived,
  }
  const saved = await ctx.tx
    .insertInto('segments.container')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) =>
      c.column('id').doUpdateSet(values).where('segments.container.branchId', '=', ctx.branch),
    )
    .returning('id')
    .executeTakeFirst()
  if (!saved) throw notFound('Container')
  await ctx.audit('segments.container_saved', { entity: 'container', entityId: id, details: values })
  await ctx.live('containers')
  return { ok: true as const }
}

export async function lend(ctx: Ctx, id: string, input: z.output<typeof ContainerLendInput>) {
  await lockContainers(ctx)
  const again = await ctx.tx
    .selectFrom('segments.containerLoan')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()
  if (again) return { ok: true as const }
  const container = await containersOfBranch(ctx)
    .where('id', '=', input.containerId)
    .where('archived', '=', false)
    .executeTakeFirst()
  if (!container) throw notFound('Container')
  const away = (await loansOfBranch(ctx))
    .filter((l) => l.containerId === container.id)
    .reduce((s, l) => s + l.outstanding + l.lost, 0)
  if (input.qty > container.owned - away) {
    throw conflict('containers_out', 'There are not that many here')
  }
  if (input.deposit) {
    ctx.require('payments.take')
    await takeDeposit(ctx, {
      ...input.deposit,
      detail: `${container.name} × ${input.qty} · ${input.holderName}`.slice(0, 120),
      orderId: id,
    })
  }
  await ctx.tx
    .insertInto('segments.containerLoan')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      containerId: container.id,
      qty: input.qty,
      holderName: input.holderName,
      holderPhone: input.holderPhone || null,
      note: input.note || null,
      outAt: ctx.now.toISOString(),
      outByName: ctx.actor.name,
      dueOn: input.dueOn ?? null,
      depositPaymentId: input.deposit?.paymentId ?? null,
    })
    .execute()
  // No name in the log: who has it is read on the page, by those with the right.
  await ctx.audit('segments.container_lent', {
    entity: 'containerLoan',
    entityId: id,
    details: { name: container.name, qty: input.qty, depositFils: input.deposit?.amountFils ?? 0 },
  })
  await ctx.live('containers')
  return { ok: true as const }
}

export async function takeBack(ctx: Ctx, loanId: string, input: z.output<typeof ContainerReturnInput>) {
  await lockContainers(ctx)
  const again = await ctx.tx
    .selectFrom('segments.containerReturn')
    .select('id')
    .where('id', '=', input.returnId)
    .executeTakeFirst()
  if (again) return { ok: true as const }
  const loan = (await loansOfBranch(ctx)).find((l) => l.id === loanId)
  if (!loan) throw notFound('Loan')
  if (input.back + input.lost > loan.outstanding) {
    throw invalid('containers_more_than_out', 'That is more than they have')
  }
  if (input.refund) {
    const allHome = input.back === loan.outstanding && loan.lost === 0
    if (!allHome || !loan.depositPaymentId) {
      throw invalid('deposit_needs_all', 'The deposit goes back when everything is home')
    }
    await ctx.allow('payments.refund')
    await refundDeposit(ctx, loan.depositPaymentId, {
      refundId: input.refund.refundId,
      reason: `${loan.name}: all returned`,
      cardDone: input.refund.cardDone,
    })
  }
  await ctx.tx
    .insertInto('segments.containerReturn')
    .values({
      id: input.returnId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      loanId,
      back: input.back,
      lost: input.lost,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('segments.container_returned', {
    entity: 'containerLoan',
    entityId: loanId,
    details: { name: loan.name, back: input.back, lost: input.lost, refunded: !!input.refund },
  })
  await ctx.live('containers')
  return { ok: true as const }
}

/** Once for each loan past its day. */
export async function remindContainers(ctx: Ctx): Promise<void> {
  const { loans } = await board(ctx)
  for (const loan of loans.filter((l) => l.overdue)) {
    await ctx.notify({
      kind: 'segments.container_overdue',
      severity: 'warning',
      branchId: ctx.branch,
      params: {
        name: loan.name,
        nameAr: loan.nameAr ?? loan.name,
        holder: loan.holderName,
        count: loan.outstanding,
      },
      link: '/containers',
      permission: 'segments.containers',
      dedupeKey: `segments.container_overdue:${loan.id}:${loan.dueOn}`,
    })
  }
}
