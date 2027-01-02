import { ReceiptChoice, type ReceiptChoices } from '@mubinflow/contracts'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { listDevices } from '../../identity/index.ts'
import { printReceipt } from './printing.ts'

const KEY = 'devices.receipts'
const Stored = z.object({
  others: ReceiptChoice.default('always'),
  tills: z.record(z.string(), ReceiptChoice).default({}),
})
const stored = (ctx: Ctx) => ctx.setting(KEY, Stored, { others: 'always', tills: {} })

const choiceOf = (saved: z.output<typeof Stored>, tillId: string | null): ReceiptChoice =>
  (tillId ? saved.tills[tillId] : saved.others) ?? 'always'

const tillsOf = async (ctx: Ctx) =>
  (await listDevices(ctx)).filter((d) => d.kind === 'till' && d.branchId === ctx.branch)

export async function receiptChoices(ctx: Ctx): Promise<ReceiptChoices> {
  const saved = await stored(ctx)
  return {
    mine: choiceOf(saved, ctx.actor.deviceId),
    others: saved.others,
    tills: (await tillsOf(ctx)).map((t) => ({ id: t.id, name: t.name, choice: choiceOf(saved, t.id) })),
  }
}

export async function saveReceiptChoice(
  ctx: Ctx,
  input: { tillId: string | null; choice: ReceiptChoice },
): Promise<{ ok: true }> {
  await ctx.lock(`devices.receipt_choice:${ctx.branch}`)
  const saved = await stored(ctx)
  const till = input.tillId ? (await tillsOf(ctx)).find((t) => t.id === input.tillId) : undefined
  if (input.tillId && !till) throw notFound('Till')
  await ctx.saveSetting(KEY, {
    others: input.tillId ? saved.others : input.choice,
    tills: input.tillId ? { ...saved.tills, [input.tillId]: input.choice } : saved.tills,
  })
  await ctx.audit('devices.receipt_choice_saved', {
    details: { choice: input.choice, till: till?.name ?? null },
  })
  await ctx.live('devices')
  return { ok: true }
}

/** Called when a bill is paid at a till. It prints only where the till is set to print by itself. */
export async function receiptAfterPayment(
  ctx: Ctx,
  input: { invoiceId: string; tillId?: string | null },
): Promise<void> {
  const tillId = input.tillId ?? ctx.actor.deviceId
  if (choiceOf(await stored(ctx), tillId) !== 'always') return
  await printReceipt(ctx, { invoiceId: input.invoiceId, tillId })
}
