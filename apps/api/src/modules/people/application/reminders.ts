import type { CreditNoteDocument, InvoiceDocument } from '@mubinflow/contracts'
import { addDays, daysBetween, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { nextMonth, previousMonth } from '../domain/time.ts'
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
  // Nothing is chased for months before the company used payroll here.
  const used = await ctx.tx.selectFrom('people.payroll').select('id').executeTakeFirst()
  if (!used && month !== thisMonth && due !== `${nextMonth(month)}-01`) return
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
  for (const branch of await listBranches(ctx)) {
    const { day, lists } = await tasks(ctx, branch.id)
    const open = lists
      .filter((l) => l.moment === 'opening')
      .flatMap((l) => l.items)
      .filter((i) => !i.done).length
    if (open === 0) continue
    await ctx.notify({
      kind: 'people.tasks_open',
      severity: 'warning',
      permission: 'people.manage_tasks',
      branchId: branch.id,
      params: { count: open },
      link: '/team/tasks',
      dedupeKey: `people.tasks:${branch.id}:${day}`,
    })
  }
}

/** Keeps what each person sold. A second delivery of the same event adds nothing. */
export async function noteSale(ctx: Ctx, invoice: InvoiceDocument): Promise<void> {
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
      netFils: invoice.totals.netFils,
      serviceChargeFils: invoice.totals.serviceChargeFils,
      // Cash tips stay with whoever received them. Card and other tips reach the company first.
      tipFils: invoice.payments.filter((p) => p.method !== 'cash').reduce((sum, p) => sum + p.tipFils, 0),
    })
    .onConflict((c) => c.columns(['companyId', 'sourceId']).doNothing())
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
    .onConflict((c) => c.columns(['companyId', 'sourceId']).doNothing())
    .execute()
}
