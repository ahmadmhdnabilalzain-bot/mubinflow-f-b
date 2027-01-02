import type { InvoiceLine } from '@mubinflow/contracts'
import { allocate, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { auditJournal } from '../../ledger/index.ts'
import { auditCsv, type FafPurchase, type FafSupply } from '../domain/audit-file.ts'
import { ofEntities, soldBy, taxScope } from './scope.ts'

const CODES = { S: 'SR', Z: 'ZR', E: 'EX', O: 'OA' } as const

interface Doc {
  id: string
  number: string
  date: string
  customer: string | null
  customerTrn: string | null
  sign: 1 | -1
  service: number
  fee: number
  vat: number
  vatOnFee: boolean
  registered: boolean
  lines: Pick<InvoiceLine, 'name' | 'netFils' | 'vatFils' | 'vatCategory'>[]
}

/** The rows of one document. Service charge and fee are supplies of their own, with the VAT the lines do not carry. */
function supplyRows(doc: Doc): FafSupply[] {
  const about = {
    customer: doc.customer ?? 'Walk-in guests',
    trn: doc.customerTrn,
    date: doc.date,
    number: doc.number,
    transaction: doc.number,
  }
  const rows = doc.lines.map((l) => ({
    description: l.name,
    netFils: l.netFils,
    vatFils: l.vatFils,
    code: doc.registered ? CODES[l.vatCategory] : ('OA' as const),
  }))
  const rest = doc.vat - rows.reduce((s, r) => s + r.vatFils, 0)
  const feeTaxed = doc.vatOnFee ? doc.fee : 0
  const [onService = 0, onFee = 0] =
    doc.service + feeTaxed ? allocate(rest, [doc.service, feeTaxed]) : [rest, 0]
  for (const [description, netFils, vatFils] of [
    ['Service charge', doc.service, onService],
    ['Municipality or tourism fee', doc.fee, onFee],
  ] as const) {
    if (netFils || vatFils) rows.push({ description, netFils, vatFils, code: vatFils ? 'SR' : 'OA' })
  }
  return rows.map((r, i) => ({
    ...about,
    ...r,
    line: i + 1,
    netFils: doc.sign * r.netFils,
    vatFils: doc.sign * r.vatFils,
  }))
}

async function supplies(ctx: Ctx, from: string, to: string, ids: string[]): Promise<FafSupply[]> {
  const { rows } = await sql<Doc>`
    select i.id, i.number, i.business_day::text as date, i.buyer ->> 'name' as customer,
           i.buyer ->> 'trn' as customer_trn, 1 as sign, i.service_charge_fils as service,
           i.municipality_fee_fils as fee, i.vat_fils as vat, (i.fee_profile ->> 'vatOnFee')::boolean as vat_on_fee,
           (i.seller ->> 'trn') is not null as registered,
           (select json_agg(json_build_object('name', l.name, 'netFils', l.net_fils, 'vatFils', l.vat_fils,
                    'vatCategory', l.vat_category) order by l.position)
              from tax.invoice_line l where l.invoice_id = i.id) as lines
      from tax.invoice i where i.business_day between ${from}::date and ${to}::date
       and ${soldBy(ctx, 'i.seller', ids)}
    union all
    select c.id, c.number, c.business_day::text, i.buyer ->> 'name', i.buyer ->> 'trn', -1, c.service_charge_fils,
           c.municipality_fee_fils, c.vat_fils, (i.fee_profile ->> 'vatOnFee')::boolean, (i.seller ->> 'trn') is not null,
           (select json_agg(json_build_object('name', l.name, 'netFils', n.net_fils, 'vatFils', n.vat_fils,
                    'vatCategory', l.vat_category) order by n.position)
              from tax.credit_note_line n join tax.invoice_line l on l.id = n.invoice_line_id
             where n.credit_note_id = c.id)
      from tax.credit_note c join tax.invoice i on i.id = c.invoice_id
     where c.business_day between ${from}::date and ${to}::date
       and ${soldBy(ctx, 'i.seller', ids)}
     order by date, number`.execute(ctx.tx)
  const others = await ctx.tx
    .selectFrom('tax.otherSale')
    .selectAll()
    .where(ofEntities(ctx, 'legalEntityId', ids))
    .where('date', '>=', from)
    .where('date', '<=', to)
    .orderBy('date')
    .execute()
  return [
    ...rows.flatMap((d) => supplyRows({ ...d, lines: d.lines ?? [] })),
    ...others.map((o) => ({
      customer: o.party,
      trn: o.partyTrn,
      date: o.date,
      number: o.number,
      transaction: o.number,
      line: 1,
      description: 'Sale of used equipment',
      netFils: o.netFils,
      vatFils: o.vatFils,
      code: 'SR' as const,
    })),
  ]
}

async function purchases(ctx: Ctx, from: string, to: string, ids: string[]): Promise<FafPurchase[]> {
  const rows = await ctx.tx
    .selectFrom('tax.purchase')
    .selectAll()
    .where(ofEntities(ctx, 'legalEntityId', ids))
    .where('date', '>=', from)
    .where('date', '<=', to)
    .orderBy('date')
    .orderBy('number')
    .execute()
  return rows.flatMap((p, index) => {
    const billed = p.lines as { description: string; netFils: number; vatFils: number }[] | null
    // Expenses and credits come without lines: the whole of them is one.
    const description = p.sourceType === 'supplier_credit' ? 'Credit from supplier' : p.number
    const lines = billed?.length ? billed : [{ description, netFils: p.netFils, vatFils: p.vatFils }]
    // Declared by the business: the VAT is shared over the lines as their prices are.
    const own = p.reverseCharge
      ? allocate(
          p.rcVatFils,
          lines.map((l) => Math.abs(l.netFils)),
        )
      : null
    return lines.map((l, i) => ({
      supplier: p.party ?? '',
      trn: p.supplierTrn,
      date: p.date,
      number: p.number,
      transaction: `P${index + 1}`,
      line: i + 1,
      description: l.description,
      netFils: l.netFils,
      vatFils: own ? (own[i] ?? 0) : l.vatFils,
      code: own ? ('RC' as const) : ('SR' as const),
    }))
  })
}

/** The records a tax auditor asks for, in the FAF layout. */
export async function auditFile(
  ctx: Ctx,
  period: { from: string; to: string; entityId?: string | null | undefined },
): Promise<{ fileName: string; content: string; documents: number }> {
  if (period.to < period.from) throw invalid('bad_period', 'The period ends before it starts')
  const scope = await taxScope(ctx, period.entityId)
  const sales = await supplies(ctx, period.from, period.to, scope.ids)
  const bought = await purchases(ctx, period.from, period.to, scope.ids)
  const content = auditCsv({
    company: {
      nameEn: scope.head.name,
      nameAr: scope.head.nameAr,
      trn: scope.trn,
      from: period.from,
      to: period.to,
      createdOn: localDate(ctx.now),
    },
    purchases: bought,
    supplies: sales,
    ledger: await auditJournal(ctx, {
      from: period.from,
      to: period.to,
      ...(scope.several ? { entityIds: scope.ids } : {}),
    }),
  })
  const documents =
    new Set(sales.map((s) => s.transaction)).size + new Set(bought.map((p) => p.transaction)).size
  await ctx.audit('tax.audit_file_exported', { details: { ...period, documents } })
  return { fileName: `faf-${scope.trn ?? 'records'}-${period.from}-${period.to}.csv`, content, documents }
}
