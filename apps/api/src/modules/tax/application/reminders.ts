import { addDays, localDate } from '@mubinflow/core'
import { VAT_REGISTRATION, VAT_RETURN } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { listLegalEntities } from '../../identity/index.ts'
import { filingPeriods } from '../domain/periods.ts'
import { ofEntities, soldBy, type TaxScope, taxScope } from './scope.ts'

const amount = (fils: number) =>
  (fils / 100).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Taxable sales of one legal entity in the 12 months up to a day, after refunds. */
export async function salesInYear(ctx: Ctx, entityId: string, day: string): Promise<number> {
  const since = addDays(day, -365)
  // Standard and zero rated supplies count towards registration; exempt ones do not.
  const taxable = sql<number>`coalesce(sum((
    select coalesce(sum((v ->> 'taxableFils')::bigint), 0) from jsonb_array_elements(doc.vat_breakdown) v
     where v ->> 'category' in ('S', 'Z'))), 0)::bigint`
  // A bill issued again with a company's name on it is the same sale, and so is the refund that made way for it.
  const sold = await ctx.tx
    .selectFrom('tax.invoice as doc')
    .select(taxable.as('fils'))
    .where('doc.businessDay', '>', since)
    .where('doc.businessDay', '<=', day)
    .where('doc.replacesInvoiceId', 'is', null)
    .where(soldBy(ctx, 'doc.seller', [entityId]))
    .executeTakeFirstOrThrow()
  const refunded = await ctx.tx
    .selectFrom('tax.creditNote as doc')
    .innerJoin('tax.invoice as i', 'i.id', 'doc.invoiceId')
    .select(taxable.as('fils'))
    .where('doc.businessDay', '>', since)
    .where('doc.businessDay', '<=', day)
    .where(soldBy(ctx, 'i.seller', [entityId]))
    .where(sql<boolean>`not exists (select 1 from tax.invoice r where r.replaces_invoice_id = i.id)`)
    .executeTakeFirstOrThrow()
  return sold.fils - refunded.fils
}

/** A company without a tax number is told when its sales reach the point where it may, or must, register. */
export async function watchRegistration(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const { mandatoryFils, voluntaryFils } = VAT_REGISTRATION
  for (const entity of await listLegalEntities(ctx)) {
    if (entity.trn) continue
    const sales = await salesInYear(ctx, entity.id, today)
    const level =
      sales > mandatoryFils
        ? 'mandatory'
        : // The last tenth before the limit: time to prepare the application.
          sales > mandatoryFils * 0.9
          ? 'near'
          : sales > voluntaryFils
            ? 'voluntary'
            : null
    if (!level) continue
    await ctx.notify({
      kind: `tax.registration_${level}`,
      severity: level === 'mandatory' ? 'critical' : level === 'near' ? 'warning' : 'info',
      params: {
        name: entity.name,
        sales: amount(sales),
        limit: amount(level === 'voluntary' ? voluntaryFils : mandatoryFils),
        days: VAT_REGISTRATION.applyWithinDays,
      },
      link: '/money/vat',
      permission: 'tax.file_returns',
      branchId: null,
      // Said once a year, except that a passed limit is said again every month until there is a number.
      dedupeKey: `vat-registration:${entity.id}:${level}:${today.slice(0, level === 'mandatory' ? 7 : 4)}`,
    })
  }
}

/** Days before the due date from which the return is mentioned. */
const REMIND_BEFORE_DAYS = 7

async function hasDocuments(ctx: Ctx, scope: TaxScope, from: string, to: string): Promise<boolean> {
  const sold = await ctx.tx
    .selectFrom('tax.invoice as i')
    .select('i.id')
    .where('i.businessDay', '>=', from)
    .where('i.businessDay', '<=', to)
    .where(soldBy(ctx, 'i.seller', scope.ids))
    .limit(1)
    .executeTakeFirst()
  if (sold) return true
  return !!(await ctx.tx
    .selectFrom('tax.purchase')
    .select('id')
    .where('date', '>=', from)
    .where('date', '<=', to)
    .where(ofEntities(ctx, 'legalEntityId', scope.ids))
    .limit(1)
    .executeTakeFirst())
}

/** The VAT return is due 28 days after its period. Says so a week ahead, and again once it is late. */
export async function watchVatReturns(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const done = new Set<string>()
  for (const entity of await listLegalEntities(ctx)) {
    const scope = await taxScope(ctx, entity.id)
    if (!scope.trn || done.has(scope.head.id)) continue
    done.add(scope.head.id)
    const filed = await ctx.tx
      .selectFrom('tax.vatReturn')
      .select(['periodFrom', 'periodTo'])
      .where(ofEntities(ctx, 'legalEntityId', [scope.head.id]))
      .orderBy('periodTo', 'desc')
      .limit(1)
      .executeTakeFirst()
    for (const { from, to } of filingPeriods(filed ?? null, today)) {
      const dueOn = addDays(to, VAT_RETURN.dueDays)
      if (today < addDays(dueOn, -REMIND_BEFORE_DAYS)) continue
      if (!(await hasDocuments(ctx, scope, from, to))) continue
      const late = today > dueOn
      await ctx.notify({
        kind: late ? 'tax.vat_return_overdue' : 'tax.vat_return_due',
        severity: late ? 'critical' : 'warning',
        params: { from, to, date: dueOn, name: scope.head.name },
        link: '/money/vat',
        permission: 'tax.file_returns',
        branchId: null,
        dedupeKey: `vat-return:${scope.head.id}:${to}:${late ? 'late' : 'due'}`,
      })
    }
  }
}
