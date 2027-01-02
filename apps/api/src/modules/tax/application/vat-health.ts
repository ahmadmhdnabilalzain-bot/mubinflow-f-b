import type { VatHealth } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { claimsWithoutPaper } from '../../ledger/index.ts'
import { vatPeriod } from './vat-period.ts'
import { vatReturn } from './vat-return.ts'

/** How long before a return's last day it is said. */
const DUE_SOON_DAYS = 7

/**
 * What an auditor would ask about, over the period waiting to be filed and the one running: everything here can still
 * be put right before a return carries it.
 */
export async function vatHealth(ctx: Ctx): Promise<VatHealth> {
  const today = localDate(ctx.now)
  const ended = await vatPeriod(ctx)
  const waiting = await vatReturn(ctx, { from: ended.from, to: ended.to })
  const running = await vatReturn(ctx, { from: addDays(ended.to, 1), to: today })
  const findings: VatHealth['findings'] = []
  const add = (
    code: VatHealth['findings'][number]['code'],
    count: number,
    vatFils = 0,
    date: string | null = null,
  ) => {
    if (count > 0) findings.push({ code, count, vatFils, date })
  }
  const total = (list: { vatFils: number }[]) => list.reduce((s, d) => s + d.vatFils, 0)

  if (!waiting.filed && waiting.documents.length > 0 && daysBetween(today, waiting.dueOn) <= DUE_SOON_DAYS) {
    add('return_due', 1, waiting.boxes.find((b) => b.box === '14')?.vatFils ?? 0, waiting.dueOn)
  }
  // A filed period is closed: what it holds was already declared.
  const open = [...(waiting.filed ? [] : waiting.documents), ...running.documents]
  const from = waiting.filed ? addDays(ended.to, 1) : ended.from

  const noTrn = await ctx.tx
    .selectFrom('tax.purchase')
    .select(['recoverableVatFils'])
    .where('sourceType', '=', 'bill')
    .where('date', '>=', from)
    .where('recoverableVatFils', '>', 0)
    .where('supplierTrn', 'is', null)
    .execute()
  add(
    'supplier_without_trn',
    noTrn.length,
    noTrn.reduce((s, p) => s + p.recoverableVatFils, 0),
  )
  const paper = await claimsWithoutPaper(ctx, from)
  add('expense_without_paper', paper.count, paper.vatFils)
  const cash = open.filter((d) => d.blockedCash)
  add('cash_over_limit', cash.length, total(cash))
  const late = open.filter((d) => d.late)
  add('late_documents', late.length, total(late))
  const stuck = await ctx.tx
    .selectFrom('tax.einvoice')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .where('state', 'in', ['incomplete', 'rejected', 'failed'])
    .executeTakeFirstOrThrow()
  add('einvoices_not_sent', Number(stuck.n))
  return { from, findings }
}

/** Runs weekly: says that there is something to look at, once for each week. */
export async function warnVatHealth(ctx: Ctx): Promise<void> {
  const { findings } = await vatHealth(ctx)
  if (findings.length === 0) return
  const today = localDate(ctx.now)
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  await ctx.notify({
    kind: 'tax.vat_health',
    severity: 'warning',
    params: { count: findings.length },
    link: '/money/vat',
    permission: 'tax.view',
    branchId: null,
    dedupeKey: `vat_health:${monday}`,
  })
}
