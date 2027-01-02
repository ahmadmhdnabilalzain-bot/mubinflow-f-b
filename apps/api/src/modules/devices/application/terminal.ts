import type { BridgeResult } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { makerNamed } from '../infrastructure/makers.ts'
import { rowsOfBranch } from './hardware.ts'
import { type Doc, type JobRow, queue } from './jobs.ts'

/** A terminal that has said nothing for this long has lost its answer. */
export const TERMINAL_SILENT_SECONDS = 150
/** A scale answers at once or not at all. */
const SCALE_SILENT_SECONDS = 30

export interface TerminalPayment {
  /** unsure: the card may or may not have been charged. */
  state: 'waiting' | 'approved' | 'declined' | 'cancelled' | 'unsure'
  slip: string | null
}

const terminalFor = async (ctx: Ctx, tillId: string | null) => {
  // The test terminal approves cards nobody has read: never where real money is taken.
  const live = ctx.services.config.env === 'production'
  const terminals = (await rowsOfBranch(ctx)).filter(
    (p) => p.kind === 'terminal' && !(live && (p.provider === 'test' || p.testMode)),
  )
  return terminals.find((t) => tillId && t.tillId === tillId) ?? terminals.find((t) => t.tillId === null)
}

/** A card machine set up for exactly this device. A kiosk uses no other: never the one at the cashier's till. */
export const hasOwnTerminal = async (ctx: Ctx, deviceId: string): Promise<boolean> =>
  (await terminalFor(ctx, deviceId))?.tillId === deviceId

/** Whether the till of this branch can send amounts to a terminal. */
export const hasTerminal = async (ctx: Ctx, tillId?: string | null): Promise<boolean> =>
  (await terminalFor(ctx, tillId ?? ctx.actor.deviceId)) !== undefined

const saleOf = (ctx: Ctx, attemptId: string) =>
  ctx.tx
    .selectFrom('devices.job')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('sourceKey', '=', `sale:${attemptId}`)
    .executeTakeFirst()

const toPayment = (sale: JobRow): TerminalPayment => ({
  state:
    sale.state === 'waiting' || sale.state === 'sending'
      ? 'waiting'
      : sale.state === 'cancelled'
        ? 'cancelled'
        : ((sale.outcome as 'approved' | 'declined' | 'cancelled' | null) ?? 'unsure'),
  slip: sale.slip,
})

async function announce(
  ctx: Ctx,
  sale: JobRow,
  result: Exclude<TerminalPayment['state'], 'waiting'>,
  slip: string | null,
  card?: BridgeResult['card'],
) {
  await ctx.emit('devices.terminal_answered', {
    ...(card ? { card } : {}),
    attemptId: sale.refId as string,
    amountFils: sale.amountFils ?? 0,
    result,
    slip,
    tillId: (sale.doc as Doc | null)?.tillId ?? null,
  })
  await ctx.live('printing', { id: sale.id })
}

/**
 * A sale whose answer was lost is asked about at once, by itself, where the machine can be asked. Once: after that
 * a person asks, or says what the machine shows.
 */
async function askOnce(ctx: Ctx, sale: JobRow): Promise<void> {
  const machine = (await rowsOfBranch(ctx)).find((p) => p.id === sale.peripheralId)
  if (!machine?.provider || !makerNamed(machine.provider)?.can.inquiry) return
  await queue(ctx, {
    peripheralId: machine.id,
    kind: 'terminal_inquiry',
    title: sale.title,
    sourceKey: `inquiry:${sale.refId}`,
    refId: sale.refId as string,
  })
}

/**
 * Sends an amount to the card terminal of a till. The answer comes later, as devices.terminal_answered or from
 * terminalPayment(). The same attempt is sent once. Null: no terminal is connected, so the cashier keys it in.
 */
export async function startTerminalPayment(
  ctx: Ctx,
  input: { attemptId: string; amountFils: number; tillId?: string | null },
): Promise<TerminalPayment | null> {
  if (input.amountFils <= 0) throw invalid('amount_needed', 'There is nothing to charge')
  await ctx.lock(`devices.terminal:${input.attemptId}`)
  const before = await saleOf(ctx, input.attemptId)
  if (before) {
    if (before.amountFils !== input.amountFils) {
      throw invalid('payment_reused', 'This payment number was used for something else')
    }
    return toPayment(before)
  }
  const terminal = await terminalFor(ctx, input.tillId ?? ctx.actor.deviceId)
  if (!terminal) return null
  await queue(ctx, {
    peripheralId: terminal.id,
    kind: 'terminal_sale',
    title: terminal.name,
    sourceKey: `sale:${input.attemptId}`,
    refId: input.attemptId,
    amountFils: input.amountFils,
    doc: { tillId: input.tillId ?? ctx.actor.deviceId },
  })
  return { state: 'waiting', slip: null }
}

export async function terminalPayment(ctx: Ctx, attemptId: string): Promise<TerminalPayment | null> {
  const sale = await saleOf(ctx, attemptId)
  return sale ? toPayment(sale) : null
}

/** Stops a payment. One the terminal has not received yet is gone at once; otherwise the terminal is asked to stop. */
export async function cancelTerminalPayment(ctx: Ctx, attemptId: string): Promise<TerminalPayment | null> {
  await ctx.lock(`devices.terminal:${attemptId}`)
  const sale = await saleOf(ctx, attemptId)
  if (!sale) return null
  const now = ctx.now.toISOString()
  if (sale.state === 'waiting') {
    // Locked against a bridge taking it at this moment.
    const stopped = await ctx.tx
      .updateTable('devices.job')
      .set({ state: 'cancelled', outcome: 'cancelled', finishedAt: now })
      .where('id', '=', sale.id)
      .where('state', '=', 'waiting')
      .returningAll()
      .executeTakeFirst()
    if (stopped) {
      await announce(ctx, stopped, 'cancelled', null)
      return toPayment(stopped)
    }
  }
  if (sale.state === 'waiting' || sale.state === 'sending') {
    await queue(ctx, {
      peripheralId: sale.peripheralId as string,
      kind: 'terminal_cancel',
      title: sale.title,
      sourceKey: `cancel:${attemptId}`,
      refId: attemptId,
    })
  }
  return toPayment((await saleOf(ctx, attemptId)) as JobRow)
}

/** Asks the terminal what became of a payment whose answer was lost. */
export async function askTerminalPayment(ctx: Ctx, attemptId: string): Promise<TerminalPayment | null> {
  await ctx.lock(`devices.terminal:${attemptId}`)
  const sale = await saleOf(ctx, attemptId)
  if (!sale) return null
  const asked = await ctx.tx
    .selectFrom('devices.job')
    .select('id')
    .where('refId', '=', attemptId)
    .where('kind', '=', 'terminal_inquiry')
    .where('state', 'in', ['waiting', 'sending'])
    .executeTakeFirst()
  if (!asked && toPayment(sale).state === 'unsure') {
    await queue(ctx, {
      peripheralId: sale.peripheralId as string,
      kind: 'terminal_inquiry',
      title: sale.title,
      refId: attemptId,
    })
  }
  return toPayment(sale)
}

/** What the terminal said, to a sale, a cancel or a question. Only an answer about the money changes the payment. */
export async function answered(ctx: Ctx, job: JobRow, result: BridgeResult): Promise<void> {
  const outcome =
    result.result === 'approved' || result.result === 'declined' || result.result === 'cancelled'
      ? result.result
      : null
  const now = ctx.now.toISOString()
  if (job.state === 'sending') {
    await ctx.tx
      .updateTable('devices.job')
      .set({
        state:
          outcome || result.result === 'done' ? 'done' : result.result === 'unsure' ? 'unsure' : 'failed',
        slip: result.slip ?? null,
        error: result.error ?? null,
        finishedAt: now,
      })
      .where('id', '=', job.id)
      .execute()
  }
  if (!job.refId) {
    // A test from the hardware page.
    await ctx.live('printing', { id: job.id })
    return
  }
  await ctx.lock(`devices.terminal:${job.refId}`)
  const sale = await saleOf(ctx, job.refId)
  if (!sale) return
  // "failed" means the terminal never got the amount, so nothing was charged.
  const said =
    job.kind === 'terminal_sale' && result.result === 'failed' ? ('declined' as const) : (outcome ?? null)
  if (said) {
    // Also after giving up: a late "approved" means the money is gone from the card all the same.
    if (sale.outcome === said) return
    const updated = await ctx.tx
      .updateTable('devices.job')
      .set({ state: 'done', outcome: said, slip: result.slip ?? sale.slip, finishedAt: now })
      .where('id', '=', sale.id)
      .returningAll()
      .executeTakeFirstOrThrow()
    await announce(ctx, updated, said, updated.slip, result.card)
  } else if (job.kind === 'terminal_sale' && job.state === 'sending') {
    await announce(ctx, sale, 'unsure', null)
    await askOnce(ctx, sale)
  }
}

/** Runs every minute on the branch's server: nobody waits for ever for a terminal or a scale. */
export async function giveUpSilent(ctx: Ctx): Promise<void> {
  const before = (seconds: number) => new Date(ctx.now.getTime() - seconds * 1_000).toISOString()
  const silent = await ctx.tx
    .updateTable('devices.job')
    .set({ state: 'unsure', error: 'no_answer', finishedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('kind', 'in', ['terminal_sale', 'terminal_cancel', 'terminal_inquiry'])
    .where('state', 'in', ['waiting', 'sending'])
    .where('queuedAt', '<', before(TERMINAL_SILENT_SECONDS))
    .returningAll()
    .execute()
  for (const job of silent) {
    if (job.kind !== 'terminal_sale') continue
    await announce(ctx, job, 'unsure', null)
    await askOnce(ctx, job)
  }
  await ctx.tx
    .updateTable('devices.job')
    .set({ state: 'failed', error: 'no_answer', finishedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'weigh')
    .where('state', 'in', ['waiting', 'sending'])
    .where('queuedAt', '<', before(SCALE_SILENT_SECONDS))
    .execute()
}
