import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { rowsOfBranch } from './hardware.ts'
import { queue } from './jobs.ts'

/**
 * Guest buzzers. The counter says which one went with an order; when the kitchen or bar has something ready, the
 * transmitter is told to ring it. The transmitter is reached by a bridge, like a printer.
 */
const transmitter = async (ctx: Ctx) => (await rowsOfBranch(ctx)).find((p) => p.kind === 'pager')

export const buzzers = async (ctx: Ctx) => ({ available: (await transmitter(ctx)) !== undefined })

export async function giveBuzzer(ctx: Ctx, orderId: string, number: number) {
  // The buzzer came back and went out again: the order that had it before no longer rings it.
  await ctx.tx
    .insertInto('devices.buzzer')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, orderId, number })
    .onConflict((c) => c.columns(['branchId', 'number']).doUpdateSet({ orderId }))
    .execute()
  return { ok: true as const }
}

async function ring(ctx: Ctx, number: number, key: string | null): Promise<void> {
  const box = await transmitter(ctx)
  if (!box) throw invalid('no_transmitter', 'No buzzer transmitter is set up here')
  await queue(ctx, {
    peripheralId: box.id,
    kind: 'page',
    title: `${box.name} ${number}`,
    doc: { buzzer: number },
    ...(key ? { sourceKey: key } : {}),
  })
}

export async function ringBuzzer(ctx: Ctx, number: number) {
  await ring(ctx, number, null)
  return { ok: true as const }
}

export async function ringForReady(ctx: Ctx, event: EventPayload<'ordering.lines_ready'>): Promise<void> {
  const held = await ctx.tx
    .selectFrom('devices.buzzer')
    .select(['number', 'branchId'])
    .where('orderId', '=', event.orderId)
    .executeTakeFirst()
  if (!held || !(await transmitter(ctx))) return
  await ring(ctx, held.number, `buzzer:${[...event.lineIds].sort()[0]}`)
}
