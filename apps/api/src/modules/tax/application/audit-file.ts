import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { getCompany } from '../../identity/index.ts'

const cell = (value: unknown) => {
  const text = String(value ?? '')
  // Spreadsheet programs run cells that start like a formula.
  const safe = /^[=+@\t]|^-(?!\d)/.test(text) ? `'${text}` : text
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
const aed = (fils: number) => (fils / 100).toFixed(2)
const row = (...values: unknown[]) => values.map(cell).join(',')

/**
 * The records a tax auditor asks for, as one CSV file with sections: the company, every sale and credit note,
 * and every purchase. The official FTA audit file layout was not available to check against.
 */
export async function auditFile(
  ctx: Ctx,
  period: { from: string; to: string },
): Promise<{ fileName: string; content: string; documents: number }> {
  if (period.to < period.from) throw invalid('bad_period', 'The period ends before it starts')
  const company = await getCompany(ctx)
  const sales = await sql<{
    type: string
    number: string
    date: string
    issuedAt: string
    customer: string | null
    customerTrn: string | null
    emirate: string
    net: number
    service: number
    fee: number
    vat: number
    total: number
    original: string | null
  }>`
    select 'invoice' as type, number, business_day as date, issued_at,
           buyer ->> 'name' as customer, buyer ->> 'trn' as customer_trn, seller ->> 'emirate' as emirate,
           net_fils as net, service_charge_fils as service, municipality_fee_fils as fee, vat_fils as vat,
           total_fils as total, null as original
      from tax.invoice where business_day between ${period.from}::date and ${period.to}::date
    union all
    select 'credit_note', c.number, c.business_day, c.issued_at, i.buyer ->> 'name', i.buyer ->> 'trn',
           i.seller ->> 'emirate', -c.net_fils, -c.service_charge_fils, -c.municipality_fee_fils, -c.vat_fils,
           -c.total_fils, i.number
      from tax.credit_note c join tax.invoice i on i.id = c.invoice_id
     where c.business_day between ${period.from}::date and ${period.to}::date
    union all
    select 'asset_sale', number, date, date::timestamptz, party, null, emirate, net_fils, 0, 0, vat_fils,
           net_fils + vat_fils, null
      from tax.other_sale where date between ${period.from}::date and ${period.to}::date
    order by date, number`.execute(ctx.tx)
  const purchases = await ctx.tx
    .selectFrom('tax.purchase')
    .selectAll()
    .where('date', '>=', period.from)
    .where('date', '<=', period.to)
    .orderBy('date')
    .execute()
  const content = [
    'COMPANY',
    row('Legal name', 'TRN', 'Period from', 'Period to', 'Created'),
    row(company.legalName, company.trn, period.from, period.to, ctx.now.toISOString()),
    '',
    'SALES',
    row(
      'Type',
      'Number',
      'Business day',
      'Issued at',
      'Customer',
      'Customer TRN',
      'Emirate',
      'Net AED',
      'Service charge AED',
      'Fee AED',
      'VAT AED',
      'Total AED',
      'Original invoice',
    ),
    ...sales.rows.map((s) =>
      row(
        s.type,
        s.number,
        s.date,
        new Date(s.issuedAt).toISOString(),
        s.customer,
        s.customerTrn,
        s.emirate,
        aed(s.net),
        aed(s.service),
        aed(s.fee),
        aed(s.vat),
        aed(s.total),
        s.original,
      ),
    ),
    '',
    'PURCHASES',
    row('Type', 'Number', 'Date', 'Supplier', 'Net AED', 'VAT AED', 'Recoverable VAT AED'),
    ...purchases.map((p) =>
      row(p.sourceType, p.number, p.date, p.party, aed(p.netFils), aed(p.vatFils), aed(p.recoverableVatFils)),
    ),
    '',
  ].join('\r\n')
  const documents = sales.rows.length + purchases.length
  await ctx.audit('tax.audit_file_exported', { details: { ...period, documents } })
  return { fileName: `audit-${company.trn ?? 'records'}-${period.from}-${period.to}.csv`, content, documents }
}
