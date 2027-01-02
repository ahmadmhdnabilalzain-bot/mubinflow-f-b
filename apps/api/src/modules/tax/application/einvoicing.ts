import {
  type CreditNoteDocument,
  type EInvoiceRecord,
  EInvoiceSettings,
  type EInvoiceState,
  type IncomingEInvoice,
  type InvoiceDocument,
  type Readiness,
} from '@mubinflow/contracts'
import { addDays, localDate, type VatBreakdown } from '@mubinflow/core'
import { EINVOICING } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { entityAt, getCompany, listBranches, listLegalEntities } from '../../identity/index.ts'
import { holidaysOf } from '../../people/index.ts'
import { addBusinessDays, buildEInvoice, checkEInvoice, type EInvoiceData } from '../domain/einvoice.ts'
import { einvoiceProvider } from '../infrastructure/einvoice-provider.ts'
import { creditNoteDocument, loadCreditNotes, loadInvoice } from '../infrastructure/rows.ts'

type IncomingFromProvider = Awaited<ReturnType<ReturnType<typeof einvoiceProvider>['receive']>>[number]

const SETTINGS_KEY = 'tax.einvoicing'
const MAX_ATTEMPTS = 8
const DEFAULTS: EInvoiceSettings = {
  enabled: false,
  licenceAuthority: null,
  itemType: null,
  itemCode: null,
  providerAppointedOn: null,
  tin: null,
  iban: null,
}

import { stored } from './scope.ts'

const settingsOf = (ctx: Ctx) => ctx.setting(SETTINGS_KEY, EInvoiceSettings, DEFAULTS)

async function buildFor(
  ctx: Ctx,
  documentType: 'invoice' | 'credit_note',
  invoiceId: string,
  documentId: string,
) {
  const stored = await loadInvoice(ctx, invoiceId)
  let document: InvoiceDocument | CreditNoteDocument = stored.document
  let vatBreakdown = stored.vatBreakdown
  if (documentType === 'credit_note') {
    const notes = await loadCreditNotes(ctx, invoiceId)
    const note = notes.find((n) => n.row.id === documentId)
    if (!note) throw notFound('Credit note')
    document = creditNoteDocument(note.row, note.lines, stored.document)
    vatBreakdown = note.row.vatBreakdown as VatBreakdown[]
  }
  const data = buildEInvoice({
    document,
    invoice: stored.document,
    vatBreakdown,
    seller: { ...stored.seller, name: stored.seller.legalName },
    settings: await settingsOf(ctx),
  })
  return { data, document, stored, problems: checkEInvoice(data) }
}

/**
 * The holidays around a day. A year the company has not confirmed is only an estimate for the days that follow the
 * moon: those count as working days, so that a deadline is never shown later than it is.
 */
async function publicHolidays(ctx: Ctx, from: string): Promise<Set<string>> {
  const year = Number(from.slice(0, 4))
  const years = [await holidaysOf(ctx, year), await holidaysOf(ctx, year + 1)]
  return new Set(years.flatMap((y) => y.days.filter((d) => y.confirmed || !d.estimated).map((d) => d.date)))
}

const asProblems = (codes: string[]) => codes.map((code) => ({ code, detail: null }))

/** Sales to a business go through the e-invoicing system. Walk-in guests are outside it. */
async function queue(
  ctx: Ctx,
  documentType: 'invoice' | 'credit_note',
  invoiceId: string,
  documentId: string,
) {
  if (!(await settingsOf(ctx)).enabled) return
  const { data, document, stored, problems } = await buildFor(ctx, documentType, invoiceId, documentId)
  if (!stored.document.buyer) return
  await ctx.tx
    .insertInto('tax.einvoice')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: stored.document.branchId,
      documentType,
      documentId,
      invoiceId,
      number: document.number,
      buyerName: stored.document.buyer.name,
      totalFils: document.totals.totalFils,
      state: problems.length ? 'incomplete' : 'waiting',
      problems: json(asProblems(problems)),
      data: json(data),
      nextAttemptAt: ctx.now.toISOString(),
      dueBy: addBusinessDays(
        stored.supplyDate,
        EINVOICING.issueWithinBusinessDays,
        await publicHolidays(ctx, stored.supplyDate),
      ),
    })
    .onConflict((c) => c.columns(['companyId', 'documentType', 'documentId']).doNothing())
    .execute()
  await ctx.live('tax', { branchId: null })
}

export const queueInvoice = (ctx: Ctx, invoice: InvoiceDocument) =>
  queue(ctx, 'invoice', invoice.id, invoice.id)
export const queueCreditNote = (ctx: Ctx, note: CreditNoteDocument) =>
  queue(ctx, 'credit_note', note.invoiceId, note.id)

async function alert(ctx: Ctx, row: { id: string; number: string; branchId: string }) {
  await ctx.notify({
    kind: 'tax.einvoice_problem',
    severity: 'warning',
    params: { number: row.number },
    link: '/money/e-invoicing',
    permission: 'tax.manage_einvoicing',
    branchId: row.branchId,
    dedupeKey: `einvoice:${row.id}:${localDate(ctx.now)}`,
  })
}

async function send(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('tax.einvoice')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
  if (row?.state !== 'waiting' && row?.state !== 'sent') return
  const attempts = row.attempts + 1
  const update = (values: Record<string, unknown>) =>
    ctx.tx.updateTable('tax.einvoice').set(values).where('id', '=', id).execute()
  try {
    const provider = einvoiceProvider()
    const answer =
      row.state === 'sent' && row.providerId
        ? await provider.status(row.providerId)
        : await provider.submit(row.data as EInvoiceData, row.id)
    const state = answer.status === 'pending' ? 'sent' : answer.status
    await update({
      state,
      attempts,
      providerId: answer.providerId,
      sentAt: row.sentAt ?? ctx.now.toISOString(),
      problems: json((answer.errors ?? []).map((detail) => ({ code: 'provider', detail }))),
      nextAttemptAt: new Date(ctx.now.getTime() + 15 * 60_000).toISOString(),
    })
    if (state === 'rejected') await alert(ctx, row)
  } catch (error) {
    const failed = attempts >= MAX_ATTEMPTS
    await update({
      attempts,
      state: failed ? 'failed' : row.state,
      problems: json([{ code: 'unreachable', detail: (error as Error).message }]),
      nextAttemptAt: new Date(ctx.now.getTime() + 2 ** attempts * 60_000).toISOString(),
    })
    if (failed) await alert(ctx, row)
  }
  await ctx.live('tax', { branchId: null })
}

/** The queue: everything whose time has come, oldest first. Runs every minute. */
export async function sendDueEInvoices(ctx: Ctx): Promise<number> {
  const due = await ctx.tx
    .selectFrom('tax.einvoice')
    .select('id')
    .where('state', 'in', ['waiting', 'sent'])
    .where('nextAttemptAt', '<=', ctx.now.toISOString())
    .orderBy('nextAttemptAt')
    .limit(50)
    .forUpdate()
    .skipLocked()
    .execute()
  for (const { id } of due) await send(ctx, id)
  return due.length
}

/**
 * Runs daily: says which e-invoices are close to, or past, the 14 business days without having been sent. One
 * message of each kind a day, as long as it stays true.
 */
export async function warnDueEInvoices(ctx: Ctx): Promise<void> {
  const today = localDate(ctx.now)
  const soon = addBusinessDays(today, 3, await publicHolidays(ctx, today))
  const waiting = await ctx.tx
    .selectFrom('tax.einvoice')
    .select(['number', 'dueBy'])
    .where('state', 'in', ['waiting', 'incomplete', 'rejected', 'failed'])
    .where('dueBy', '<=', soon)
    .orderBy('dueBy')
    .orderBy('number')
    .execute()
  for (const [kind, list] of [
    ['overdue', waiting.filter((r) => r.dueBy < today)],
    ['due', waiting.filter((r) => r.dueBy >= today)],
  ] as const) {
    const first = list[0]
    if (!first) continue
    await ctx.notify({
      kind: `tax.einvoice_${kind}`,
      severity: kind === 'overdue' ? 'critical' : 'warning',
      params: { number: first.number, count: list.length, date: first.dueBy },
      link: '/money/e-invoicing',
      permission: 'tax.manage_einvoicing',
      branchId: null,
      dedupeKey: `einvoice-${kind}:${today}`,
    })
  }
}

const recordOf = (row: {
  id: string
  documentType: 'invoice' | 'credit_note'
  documentId: string
  invoiceId: string
  number: string
  buyerName: string
  totalFils: number
  state: EInvoiceState
  problems: unknown
  attempts: number
  sentAt: string | null
  dueBy: string
  providerId: string | null
}): EInvoiceRecord => ({
  id: row.id,
  documentType: row.documentType,
  documentId: row.documentId,
  invoiceId: row.invoiceId,
  number: row.number,
  buyerName: row.buyerName,
  totalFils: row.totalFils,
  state: row.state,
  problems: row.problems as EInvoiceRecord['problems'],
  attempts: row.attempts,
  sentAt: row.sentAt,
  dueBy: row.dueBy,
  providerId: row.providerId,
})

export async function listEInvoices(
  ctx: Ctx,
  query: { limit: number; cursor?: string | undefined; state?: EInvoiceState | undefined },
) {
  let select = ctx.tx
    .selectFrom('tax.einvoice')
    .selectAll()
    .orderBy('id', 'desc')
    .limit(query.limit + 1)
  if (query.state) select = select.where('state', '=', query.state)
  if (query.cursor) select = select.where('id', '<', query.cursor)
  const rows = await select.execute()
  const items = rows.slice(0, query.limit).map(recordOf)
  return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null }
}

/** After a setting was fixed: build the data again and send it now. */
export async function retryEInvoice(ctx: Ctx, id: string): Promise<EInvoiceRecord> {
  const find = () => ctx.tx.selectFrom('tax.einvoice').selectAll().where('id', '=', id)
  const row = await find().forUpdate().executeTakeFirst()
  if (!row) throw notFound('E-invoice')
  if (row.state === 'accepted' || row.state === 'sent') {
    throw conflict('already_sent', 'This e-invoice was already delivered')
  }
  const { data, problems } = await buildFor(ctx, row.documentType, row.invoiceId, row.documentId)
  await ctx.tx
    .updateTable('tax.einvoice')
    .set({
      data: json(data),
      problems: json(asProblems(problems)),
      state: problems.length ? 'incomplete' : 'waiting',
      attempts: 0,
    })
    .where('id', '=', id)
    .execute()
  if (!problems.length) await send(ctx, id)
  return recordOf(await find().executeTakeFirstOrThrow())
}

export async function receiveEInvoices(ctx: Ctx): Promise<number> {
  if (!(await settingsOf(ctx)).enabled) return 0
  let received = 0
  // Each tax number has its own address at the authority, so each is asked for.
  const arrived: { invoice: IncomingFromProvider; entityId: string | null }[] = []
  for (const entity of await listLegalEntities(ctx)) {
    if (!entity.trn) continue
    for (const invoice of await einvoiceProvider().receive(entity.trn)) {
      arrived.push({ invoice, entityId: stored(ctx, entity) })
    }
  }
  for (const { invoice, entityId } of arrived) {
    const inserted = await ctx.tx
      .insertInto('tax.incomingEinvoice')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        legalEntityId: entityId,
        ...invoice,
        data: json(invoice.data),
        receivedAt: ctx.now.toISOString(),
      })
      .onConflict((c) => c.columns(['companyId', 'providerId']).doNothing())
      .returning('id')
      .executeTakeFirst()
    if (inserted) received += 1
  }
  if (received) await ctx.live('tax', { branchId: null })
  return received
}

/** Supplier e-invoices received. Purchasing turns them into supplier bills. */
export async function incomingEInvoices(
  ctx: Ctx,
  options: { status?: 'new' | 'used' } = {},
): Promise<(IncomingEInvoice & { data: unknown; entityId: string })[]> {
  let select = ctx.tx.selectFrom('tax.incomingEinvoice').selectAll().orderBy('receivedAt', 'desc')
  if (options.status) select = select.where('status', '=', options.status)
  const rows = await select.execute()
  return rows.map((r) => ({
    id: r.id,
    supplierName: r.supplierName,
    supplierTrn: r.supplierTrn,
    number: r.number,
    date: r.date,
    netFils: r.netFils,
    vatFils: r.vatFils,
    totalFils: r.totalFils,
    status: r.status,
    receivedAt: r.receivedAt,
    data: r.data,
    entityId: r.legalEntityId ?? ctx.companyId,
  }))
}

/** Purchasing says which bill it made of a received e-invoice. */
export async function markIncomingUsed(ctx: Ctx, id: string, billId: string): Promise<void> {
  const invoice = await ctx.tx
    .selectFrom('tax.incomingEinvoice')
    .select(['legalEntityId', 'date'])
    .where('id', '=', id)
    .executeTakeFirst()
  // The bill is the branch's, and its VAT is claimed by the branch's company: it must be the one invoiced. Checked
  // here as well as when a draft is made, for a bill that names its e-invoice itself.
  if (invoice && stored(ctx, await entityAt(ctx, ctx.branchId, invoice.date)) !== invoice.legalEntityId) {
    throw conflict('einvoice_other_company', 'This e-invoice is for another of your companies')
  }
  const row = await ctx.tx
    .updateTable('tax.incomingEinvoice')
    .set({ status: 'used', usedBy: billId })
    .where('id', '=', id)
    .where('status', '=', 'new')
    .returning('id')
    .executeTakeFirst()
  if (!row) throw conflict('already_used', 'This e-invoice is already a bill')
}

export async function readiness(ctx: Ctx): Promise<Readiness> {
  const [company, branches, settings] = [
    await getCompany(ctx),
    await listBranches(ctx),
    await settingsOf(ctx),
  ]
  const since = addDays(localDate(ctx.now), -365)
  const { rows } = await sql<{ sales: number }>`
    select (coalesce((select sum(net_fils) from tax.invoice where business_day > ${since}::date and replaces_invoice_id is null), 0)
          - coalesce((select sum(c.net_fils) from tax.credit_note c where c.business_day > ${since}::date
                        and not exists (select 1 from tax.invoice r where r.replaces_invoice_id = c.invoice_id)), 0))::bigint as sales`.execute(
    ctx.tx,
  )
  const sales = rows[0]?.sales ?? 0
  const group = company.largeTaxpayer || sales >= EINVOICING.largeRevenueFils ? 'large' : 'others'
  const open = branches.filter((b) => b.status !== 'closed')
  return {
    settings,
    salesLast12MonthsFils: sales,
    group,
    ...EINVOICING[group],
    provider: einvoiceProvider().name,
    checks: [
      { key: 'trn', ok: (await listLegalEntities(ctx)).every((e) => !!e.trn) },
      { key: 'licence', ok: open.every((b) => b.tradeLicenceNo || company.tradeLicenceNo) },
      { key: 'authority', ok: !!settings.licenceAuthority },
      { key: 'address', ok: open.every((b) => b.address) },
      { key: 'item_code', ok: !!settings.itemType && !!settings.itemCode },
      { key: 'provider', ok: !!settings.providerAppointedOn },
      { key: 'enabled', ok: settings.enabled },
    ],
  }
}

export async function saveEInvoiceSettings(ctx: Ctx, input: EInvoiceSettings): Promise<Readiness> {
  await ctx.saveSetting(SETTINGS_KEY, input, null)
  await ctx.audit('tax.einvoicing_changed', { details: { ...input } })
  return readiness(ctx)
}

/**
 * Input VAT is safe only where the purchase came as the law says. From the day large suppliers must send e-invoices
 * until the day all must, nobody can tell which applies to a supplier, so those are shown as open to doubt.
 */
export async function missingEInvoices(ctx: Ctx, limit: number) {
  const rows = await ctx.tx
    .selectFrom('tax.purchase as p')
    .select(['p.date', 'p.party', 'p.number', 'p.vatFils'])
    .select((eb) => eb.fn.countAll<number>().over().as('total'))
    .where('p.sourceType', 'in', ['bill', 'expense'])
    .where('p.supplierTrn', 'is not', null)
    .where('p.recoverableVatFils', '>', 0)
    // Imports have no UAE e-invoice to wait for.
    .where('p.reverseCharge', 'is', null)
    .where('p.date', '>=', EINVOICING.large.liveBy)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('tax.incomingEinvoice as i')
            .select('i.id')
            .where((eb) =>
              eb.or([
                eb('i.usedBy', '=', eb.ref('p.sourceId')),
                eb.and([
                  eb('i.supplierTrn', '=', eb.ref('p.supplierTrn')),
                  eb('i.number', '=', eb.ref('p.number')),
                ]),
              ]),
            ),
        ),
      ),
    )
    .orderBy('p.date', 'desc')
    .orderBy('p.id', 'desc')
    .limit(limit)
    .execute()
  const items = rows.map((r) => ({
    date: r.date,
    supplier: r.party,
    number: r.number,
    vatFils: r.vatFils,
    certain: r.date >= EINVOICING.others.liveBy,
  }))
  return { items, total: Number(rows[0]?.total ?? 0) }
}
