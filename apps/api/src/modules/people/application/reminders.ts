import type { CreditNoteDocument, EventPayload, InvoiceDocument } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { previousMonth } from '../domain/time.ts'
import { allStaff } from './common.ts'
import { dueOn, unpaidMonth } from './payroll.ts'
import { tasks } from './tasks.ts'

/** Days before expiry at which a reminder goes out. */
const STEPS = [0, 7, 14, 30, 60, 90]

export async function remindExpiringDocuments(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const staff = (await allStaff(ctx)).filter((s) => !s.endDate || s.endDate >= today)
  const documents = await ctx.tx
    .selectFrom('people.document')
    .select(['id', 'staffId', 'kind', 'expiresOn'])
    .where('removedAt', 'is', null)
    .where('expiresOn', '<=', addDays(today, STEPS.at(-1) as number))
    .execute()
  for (const doc of documents) {
    const person = staff.find((s) => s.id === doc.staffId)
    const expiresOn = doc.expiresOn as string
    if (!person) continue
    const left = daysBetween(today, expiresOn)
    const step = STEPS.find((s) => left <= s) ?? 0
    const note = {
      kind: left < 0 ? 'people.document_expired' : 'people.document_expiring',
      severity: left <= 14 ? ('critical' as const) : ('warning' as const),
      params: { name: person.name, day: expiresOn },
    }
    const key = `people.doc:${doc.id}:${expiresOn}:${left < 0 ? 'expired' : step}`
    await ctx.notify({
      ...note,
      permission: 'people.manage_staff',
      branchId: person.homeBranchId,
      link: '/team/staff',
      dedupeKey: key,
    })
    if (person.userId)
      await ctx.notify({ ...note, userId: person.userId, link: '/my', dedupeKey: `${key}:own` })
  }
}

/** Wages are due on the 1st of the next month: remind a week ahead, three days ahead, on the day and after. */
export async function remindWages(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const day = Number(today.slice(8))
  const thisMonth = today.slice(0, 7)
  const month = day >= 25 ? thisMonth : previousMonth(thisMonth)
  const due = dueOn(month)
  const left = daysBetween(today, due)
  if (left > 7 || left < -10) return
  if (!(await unpaidMonth(ctx, month))) return
  const step = left > 3 ? 'week' : left > 0 ? 'soon' : left === 0 ? 'today' : 'late'
  await ctx.notify({
    kind: step === 'late' ? 'people.wages_late' : 'people.wages_due',
    severity: step === 'late' ? 'critical' : 'warning',
    permission: 'people.run_payroll',
    branchId: null,
    params: { month, day: due },
    link: '/team/payroll',
    dedupeKey: `people.wages:${month}:${step}`,
  })
}

export async function remindOpenTasks(ctx: Ctx): Promise<void> {
  const { day, lists } = await tasks(ctx, ctx.branch)
  const open = lists
    .filter((l) => l.moment === 'opening')
    .flatMap((l) => l.items)
    .filter((i) => !i.done).length
  if (open === 0) return
  await ctx.notify({
    kind: 'people.tasks_open',
    severity: 'warning',
    permission: 'people.manage_tasks',
    branchId: ctx.branch,
    params: { count: open },
    link: '/team/tasks',
    dedupeKey: `people.tasks:${ctx.branch}:${day}`,
  })
}

const localHour = (at: string | undefined): number | null =>
  at ? new Date(Date.parse(at) + UAE_OFFSET_MINUTES * 60_000).getUTCHours() : null

/** Keeps what each person sold. A second delivery of the same event adds nothing. */
export async function noteSale(ctx: Ctx, invoice: InvoiceDocument): Promise<void> {
  // A replacement repeats a sale: its guests and the tips already on the old invoice are counted there.
  const replacement = !!invoice.replacesInvoiceId
  const tipped = replacement ? invoice.payments.filter((p) => p.fresh) : invoice.payments
  await ctx.tx
    .insertInto('people.sale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: invoice.branchId,
      sourceId: invoice.id,
      invoiceId: invoice.id,
      userId: invoice.staffId,
      businessDay: invoice.businessDay,
      localHour: localHour(invoice.issuedAt),
      covers: replacement ? null : (invoice.covers ?? null),
      netFils: invoice.totals.netFils,
      serviceChargeFils: invoice.totals.serviceChargeFils,
      // Cash tips stay with whoever received them. Card and other tips reach the company first.
      tipFils: tipped.filter((p) => p.method !== 'cash').reduce((sum, p) => sum + p.tipFils, 0),
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'sourceId']).doNothing())
    .execute()
}

/** A tip keyed in after the invoice was made is not on it. A second delivery adds nothing. */
export async function noteAddedTip(ctx: Ctx, tip: EventPayload<'payments.captured'>): Promise<void> {
  if (!tip.tipOf) return
  await ctx.tx
    .insertInto('people.sale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      sourceId: tip.paymentId,
      invoiceId: tip.invoiceId ?? tip.paymentId,
      userId: tip.staffId,
      businessDay: tip.businessDay,
      netFils: 0,
      serviceChargeFils: 0,
      tipFils: tip.tipFils,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'sourceId']).doNothing())
    .execute()
}

/**
 * A tip given back to the guest is no longer the staff's: it comes out of the pool of the day it went back. Cash tips
 * were never in the pool. A second delivery takes nothing more.
 */
export async function noteReturnedTip(ctx: Ctx, refund: EventPayload<'payments.refunded'>): Promise<void> {
  if (!refund.tipFils || refund.method === 'cash') return
  await ctx.tx
    .insertInto('people.sale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      sourceId: refund.refundId,
      // Not an invoice of its own: sales are counted where the two ids are the same.
      invoiceId: refund.referenceId,
      userId: refund.staffId,
      businessDay: refund.businessDay,
      netFils: 0,
      serviceChargeFils: 0,
      tipFils: -refund.tipFils,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'sourceId']).doNothing())
    .execute()
}

export async function noteCreditNote(ctx: Ctx, note: CreditNoteDocument): Promise<void> {
  const original = await ctx.tx
    .selectFrom('people.sale')
    .select('userId')
    .where('sourceId', '=', note.invoiceId)
    .executeTakeFirst()
  await ctx.tx
    .insertInto('people.sale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: note.branchId,
      sourceId: note.id,
      invoiceId: note.invoiceId,
      userId: original?.userId ?? null,
      businessDay: note.businessDay,
      netFils: -note.totals.netFils,
      serviceChargeFils: -note.totals.serviceChargeFils,
      tipFils: 0,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'sourceId']).doNothing())
    .execute()
}
