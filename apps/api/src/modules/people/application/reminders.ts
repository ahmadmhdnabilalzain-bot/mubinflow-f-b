import type { CreditNoteDocument, EventPayload, InvoiceDocument } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { emiratiRules, labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { previousMonth } from '../domain/time.ts'
import { allStaff } from './common.ts'
import { dueOn, standingOf, unpaidMonth } from './payroll.ts'
import { establishmentsOf } from './staff.ts'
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
  await remindComingWages(ctx)
  await remindLateWages(ctx)
  await remindFinalPay(ctx)
}

async function remindComingWages(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const day = Number(today.slice(8))
  const thisMonth = today.slice(0, 7)
  const month = day >= 25 ? thisMonth : previousMonth(thisMonth)
  const due = dueOn(month)
  const left = daysBetween(today, due)
  if (left > 7 || left < -10) return
  if (!(await unpaidMonth(ctx, month))) return
  // Once approved, what counts is the share that was moved, and `remindLateWages` follows it.
  const approved = await ctx.tx
    .selectFrom('people.payroll')
    .select('status')
    .where('month', '=', month)
    .where('status', '=', 'approved')
    .executeTakeFirst()
  if (left < 0 && approved) return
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

/** Approved months with less than the share moved: say so, and again at each step the ministry takes. */
async function remindLateWages(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const open = await ctx.tx
    .selectFrom('people.payroll')
    .select(['id', 'month', 'dueOn'])
    .where('status', '=', 'approved')
    .where('dueOn', '<', today)
    .execute()
  for (const payroll of open) {
    const lines = await ctx.tx
      .selectFrom('people.payrollLine')
      .select(['staffId', 'netFils'])
      .where('payrollId', '=', payroll.id)
      .execute()
    const standing = await standingOf(ctx, payroll, lines)
    if (standing.compliant) continue
    const stage = standing.stage
    await ctx.notify({
      kind: stage ? `people.wages_stage_${stage.code}` : 'people.wages_late',
      severity: 'critical',
      permission: 'people.run_payroll',
      branchId: null,
      params: {
        month: payroll.month,
        day: payroll.dueOn,
        days: stage?.day ?? 0,
        percent: Math.floor(standing.shareBp / 100),
      },
      link: '/team/payroll',
      dedupeKey: `people.wages:${payroll.month}:${stage ? stage.code : 'late'}`,
    })
  }
}

/** Everything a leaver is owed is due within 14 days of the last day. */
async function remindFinalPay(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const within = labourRules(today).finalPayWithinDays
  // Older leavers were settled before the system, or have been chased for months already.
  const leavers = (await allStaff(ctx)).filter(
    (s) => s.endDate && s.endDate >= addDays(today, -90) && addDays(s.endDate, within) < today,
  )
  if (leavers.length === 0) return
  const paidBefore = new Set(
    (await ctx.tx.selectFrom('people.pay').select('staffId').execute()).map((p) => p.staffId),
  )
  for (const person of leavers) {
    const end = person.endDate as string
    if (!paidBefore.has(person.id)) continue
    const line = await ctx.tx
      .selectFrom('people.payrollLine as l')
      .innerJoin('people.payroll as p', 'p.id', 'l.payrollId')
      .select(['p.id', 'p.status', 'l.netFils'])
      .where('p.month', '=', end.slice(0, 7))
      .where('l.staffId', '=', person.id)
      .executeTakeFirst()
    if (line?.status === 'paid') continue
    if (line) {
      const moved = await ctx.tx
        .selectFrom('people.wageTransfer')
        .select('amountFils')
        .where('payrollId', '=', line.id)
        .where('staffId', '=', person.id)
        .execute()
      if (moved.reduce((sum, m) => sum + m.amountFils, 0) >= line.netFils) continue
    }
    const day = addDays(end, within)
    await ctx.notify({
      kind: 'people.final_pay_overdue',
      severity: 'critical',
      permission: 'people.run_payroll',
      branchId: null,
      params: { name: person.name, day },
      link: '/team/payroll',
      dedupeKey: `people.final_pay:${person.id}:${end}`,
    })
  }
}

/** Taking on the twentieth and the fiftieth person brings Emiratisation duties: say it once at each. */
export async function remindEmiratisation(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const staff = (await allStaff(ctx)).filter(
    (s) => s.startDate <= today && (!s.endDate || s.endDate >= today),
  )
  const rules = emiratiRules(today)
  // Each trade licence is an establishment of its own.
  for (const establishment of await establishmentsOf(ctx, staff)) {
    if (establishment.rule === 'none') continue
    const reached = establishment.rule === 'large' ? rules.largeFrom : rules.smallFrom
    await ctx.notify({
      kind: establishment.rule === 'large' ? 'people.emiratis_large' : 'people.emiratis_small',
      severity: 'warning',
      permission: 'people.manage_staff',
      branchId: null,
      params: { count: reached, name: establishment.name },
      link: '/team/staff',
      dedupeKey: `people.emiratis:${establishment.id}:${reached}`,
    })
  }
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
      orderId: invoice.orderId ?? null,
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
  const sale = await ctx.tx
    .selectFrom('people.sale')
    .select('orderId')
    .where('invoiceId', '=', tip.invoiceId ?? tip.paymentId)
    .where('orderId', 'is not', null)
    .executeTakeFirst()
  await ctx.tx
    .insertInto('people.sale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      sourceId: tip.paymentId,
      invoiceId: tip.invoiceId ?? tip.paymentId,
      orderId: sale?.orderId ?? null,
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
