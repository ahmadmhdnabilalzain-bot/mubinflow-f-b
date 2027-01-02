import type { BillDraft, BillDraftSummary, ReaderSettings, ReaderState } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { aiProblem } from '../../../platform/ai/account.ts'
import { askModel } from '../../../platform/ai/ask.ts'
import { AiError } from '../../../platform/ai/types.ts'
import type { Ctx } from '../../../platform/context.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { runAs } from '../../../platform/http.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import type { Services } from '../../../platform/services.ts'
import { entityAt } from '../../identity/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { incomingEInvoices, markIncomingUsed } from '../../tax/index.ts'
import { billKey } from '../domain/amounts.ts'
import { joinLine, type KnownIngredient, type Learned, textKey } from '../domain/reading.ts'
import {
  BILL_INSTRUCTIONS,
  BILL_SCHEMA,
  type BillDocument,
  billFromAnswer,
  claudeReader,
  fileReader,
  practiceBillAnswer,
  practiceReader,
  type ReadBill,
  ReadError,
} from '../infrastructure/bill-reader.ts'
import { listSuppliers } from './suppliers.ts'

const READY_KEY = 'purchasing.reader_ready'
const Ready = z.object({ ready: z.boolean(), practice: z.boolean() })
const testAvailable = (ctx: Ctx) => ctx.services.config.env !== 'production'
const accountOf = (ctx: Ctx) => ctx.tx.selectFrom('purchasing.readerAccount').selectAll().executeTakeFirst()

export async function readerState(ctx: Ctx): Promise<ReaderState> {
  const account = await accountOf(ctx)
  return {
    provider: account?.provider ?? null,
    hasKey: Boolean(account?.sealedKey),
    testAvailable: testAvailable(ctx),
  }
}

export async function saveReader(ctx: Ctx, input: z.output<typeof ReaderSettings>): Promise<ReaderState> {
  if (input.provider === 'test' && !testAvailable(ctx)) {
    throw invalid('test_reader_off', 'The practice reader is not available on a live system')
  }
  await ctx.lock('purchasing.reader_account')
  const before = await accountOf(ctx)
  const values = {
    provider: input.provider,
    sealedKey: input.apiKey ? await ctx.seal(input.apiKey) : (before?.sealedKey ?? null),
  }
  await ctx.tx
    .insertInto('purchasing.readerAccount')
    .values({
      id: sql<string>`platform.stable_id('purchasing.reader_account', ${ctx.companyId}::text)`,
      companyId: ctx.companyId,
      ...values,
    })
    .onConflict((c) => c.column('companyId').doUpdateSet(values))
    .execute()
  const practice = input.provider === 'test'
  await ctx.saveSetting(READY_KEY, { ready: practice || Boolean(values.sealedKey), practice }, null)
  await ctx.audit('purchasing.reader_saved', { details: { provider: input.provider } })
  await ctx.live('purchasing', { branchId: null })
  return readerState(ctx)
}

export async function readerReady(ctx: Ctx): Promise<boolean> {
  const { ready, practice } = await ctx.setting(READY_KEY, Ready, { ready: false, practice: false })
  return ready && (!practice || testAvailable(ctx))
}

const READABLE = /^(image\/|application\/pdf|text\/)/

/** What can be opened without a reading service: a PDF's own text, or a picture to type from. */
const HERE = /^(image\/|application\/pdf)/

/** Some files are read here; a photo needs the reader to be set up. */
export const canRead = async (ctx: Ctx, mime: string): Promise<boolean> =>
  HERE.test(mime) || (await readerReady(ctx)) || (await aiProblem(ctx)) === null

export async function startReading(ctx: Ctx, fileId: string): Promise<{ id: string }> {
  const file = await ctx.tx
    .selectFrom('platform.file')
    .select(['mime', 'permission'])
    .where('id', '=', fileId)
    .executeTakeFirst()
  if (!file) throw notFound('File')
  if (!READABLE.test(file.mime)) throw invalid('file_type', 'This kind of file cannot be read')
  if (!(await canRead(ctx, file.mime))) {
    throw invalid('reader_off', 'Reading bills is not set up yet')
  }
  // A bill shows prices.
  await protectFile(ctx, fileId, 'purchasing.view')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.billDraft')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      fileId,
      fileMime: file.mime,
      status: 'waiting',
      madeBy: ctx.actor.name,
    })
    .execute()
  await ctx.audit('purchasing.bill_read', { entity: 'draft', entityId: id })
  await ctx.live('purchasing')
  return { id }
}

/**
 * A supplier's e-invoice as a draft, checked on the same screen as a photographed bill. Asking twice gives the same
 * draft.
 */
export async function draftFromEInvoice(
  ctx: Ctx,
  einvoiceId: string,
): Promise<{ id: string | null; billId: string | null }> {
  await ctx.lock(`purchasing.einvoice:${einvoiceId}`)
  const invoice = (await incomingEInvoices(ctx, { status: 'new' })).find((i) => i.id === einvoiceId)
  if (!invoice) throw notFound('E-invoice')
  // Booked at a branch of another company, that one would claim the VAT of an invoice that is not its own.
  if ((await entityAt(ctx, ctx.branch, invoice.date)).id !== invoice.entityId) {
    throw conflict(
      'einvoice_other_company',
      'This e-invoice is for another of your companies. Choose one of its branches',
    )
  }
  const open = await draftsOf(ctx)
    .where('einvoiceId', '=', einvoiceId)
    .where('status', '=', 'ready')
    .executeTakeFirst()
  if (open) return { id: open.id, billId: null }
  const given = (invoice.data as { lines?: { description: string; netFils: number; vatFils: number }[] })
    .lines
  // Typed in from paper already: the e-invoice belongs to that bill, and nothing is booked again.
  const supplierId = await supplierOf(ctx, {
    supplierName: invoice.supplierName,
    supplierTrn: invoice.supplierTrn,
  })
  const entered = supplierId
    ? await ctx.tx
        .selectFrom('purchasing.bill')
        .select('id')
        .where('supplierId', '=', supplierId)
        .where('numberKey', '=', billKey(invoice.number))
        .executeTakeFirst()
    : undefined
  if (entered) {
    await markIncomingUsed(ctx, einvoiceId, entered.id)
    await ctx.live('purchasing')
    return { id: null, billId: entered.id }
  }
  const lines = given?.length
    ? given
    : [{ description: invoice.number, netFils: invoice.netFils, vatFils: invoice.vatFils }]
  const reading: ReadBill = {
    supplierName: invoice.supplierName,
    supplierTrn: invoice.supplierTrn,
    number: invoice.number,
    date: invoice.date,
    netAed: invoice.netFils / 100,
    vatAed: invoice.vatFils / 100,
    totalAed: invoice.totalFils / 100,
    lines: lines.map((l) => ({
      text: l.description,
      quantity: null,
      unit: null,
      netAed: l.netFils / 100,
      vatAed: l.vatFils / 100,
    })),
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('purchasing.billDraft')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      einvoiceId,
      status: 'ready',
      reader: 'einvoice',
      reading: json(reading),
      madeBy: ctx.actor.name,
    })
    .execute()
  await ctx.live('purchasing')
  return { id, billId: null }
}

const draftsOf = (ctx: Ctx) =>
  ctx.tx.selectFrom('purchasing.billDraft').selectAll().where('branchId', '=', ctx.branch)

const summary = (r: {
  id: string
  status: string
  problem: string | null
  reading: unknown
  createdAt: string
}): BillDraftSummary => {
  const reading = r.reading as ReadBill | null
  return {
    id: r.id,
    status: r.status as BillDraftSummary['status'],
    problem: r.problem,
    supplierName: reading?.supplierName ?? null,
    number: reading?.number ?? null,
    createdAt: r.createdAt,
  }
}

export async function listDrafts(ctx: Ctx): Promise<BillDraftSummary[]> {
  const rows = await draftsOf(ctx)
    .where('status', 'not in', ['posted', 'discarded'])
    .orderBy('createdAt', 'desc')
    .limit(50)
    .execute()
  return rows.map(summary)
}

const fils = (aed: number | null) =>
  aed === null || !Number.isFinite(aed) || aed < 0 || aed > 100_000_000 ? null : Math.round(aed * 100)

const learnedFrom = async (ctx: Ctx, supplierId: string): Promise<Map<string, Learned>> =>
  new Map(
    (
      await ctx.tx
        .selectFrom('purchasing.lineAlias')
        .select(['textKey', 'account', 'ingredientId', 'perUnitQty'])
        .where('supplierId', '=', supplierId)
        .execute()
    ).map((a) => [a.textKey, a]),
  )

/** Which of our suppliers printed this: by tax number first, then by name. */
async function supplierOf(
  ctx: Ctx,
  reading: Pick<ReadBill, 'supplierName' | 'supplierTrn'>,
): Promise<string | null> {
  const suppliers = (await listSuppliers(ctx)).filter((s) => s.status === 'active')
  const trn = reading.supplierTrn?.replace(/\D/g, '')
  const byTrn = trn ? suppliers.find((s) => s.trn === trn) : undefined
  if (byTrn) return byTrn.id
  const printed = textKey(reading.supplierName ?? '')
  if (!printed) return null
  const byName = suppliers.filter((s) =>
    [s.name, s.nameAr].some((n) => {
      const key = textKey(n ?? '')
      return key && (printed.includes(key) || key.includes(printed))
    }),
  )
  return byName.length === 1 ? (byName[0]?.id ?? null) : null
}

/** Delivery lines of this supplier that no bill covers yet, newest first. */
const unbilled = (ctx: Ctx, supplierId: string) =>
  ctx.tx
    .selectFrom('purchasing.receiptLine as l')
    .innerJoin('purchasing.receipt as r', 'r.id', 'l.receiptId')
    .leftJoin('purchasing.billLine as b', 'b.receiptLineId', 'l.id')
    .select(['l.id', 'l.ingredientId', 'l.packQty', 'l.packs'])
    .where('r.supplierId', '=', supplierId)
    .where('r.branchId', '=', ctx.branch)
    .where('b.id', 'is', null)
    .where('l.packs', '>', 0)
    .where('l.consigned', '=', false)
    .orderBy('r.createdAt', 'desc')
    .execute()

export async function getDraft(ctx: Ctx, id: string, chosenSupplier?: string): Promise<BillDraft> {
  const row = await draftsOf(ctx).where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Draft')
  const reading = row.reading as ReadBill | null
  const supplierId = chosenSupplier ?? (reading ? await supplierOf(ctx, reading) : null)
  const ingredients: KnownIngredient[] = (await ingredientIndex(ctx))
    .filter((i) => i.status === 'active' && i.kind === 'bought')
    .map((i) => ({ id: i.id, name: i.name, nameAr: i.nameAr ?? null, baseUnit: i.baseUnit, packs: i.packs }))
  const learned = supplierId ? await learnedFrom(ctx, supplierId) : new Map<string, Learned>()
  const open = supplierId ? await unbilled(ctx, supplierId) : []
  const used = new Set<string>()
  const lines = (reading?.lines ?? []).map((l) => {
    const joined = joinLine(l, ingredients, learned)
    // The delivery of the same thing, the closest in quantity.
    const delivery = open
      .filter((d) => d.ingredientId === joined.ingredientId && !used.has(d.id))
      .map((d) => ({ id: d.id, qty: Math.round((d.packQty * d.packs) / 1_000) }))
      .sort((a, b) => Math.abs(a.qty - (joined.qty ?? a.qty)) - Math.abs(b.qty - (joined.qty ?? b.qty)))[0]
    if (delivery) used.add(delivery.id)
    return {
      text: l.text,
      quantity: l.quantity,
      unit: l.unit,
      netFils: fils(l.netAed),
      vatFils: fils(l.vatAed),
      ...joined,
      qty: joined.qty ?? (delivery && l.quantity === null ? delivery.qty : null),
      receiptLineId: delivery?.id ?? null,
    }
  })
  return {
    ...summary(row),
    fileId: row.fileId,
    fileMime: row.fileMime,
    practice: row.reader === 'test',
    fromFile: row.reader === 'file',
    einvoiceId: row.einvoiceId,
    supplierId,
    printedSupplier: reading?.supplierName ?? null,
    printedTrn: reading?.supplierTrn ?? null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(reading?.date ?? '') ? (reading?.date ?? null) : null,
    printed: {
      netFils: fils(reading?.netAed ?? null),
      vatFils: fils(reading?.vatAed ?? null),
      totalFils: fils(reading?.totalAed ?? null),
    },
    lines,
  }
}

export async function moveDraft(ctx: Ctx, id: string, action: 'retry' | 'discard') {
  const row = await draftsOf(ctx).where('id', '=', id).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Draft')
  if (row.status === 'posted') throw conflict('draft_used', 'This bill was already saved')
  await ctx.tx
    .updateTable('purchasing.billDraft')
    .set(
      action === 'discard' ? { status: 'discarded' } : { status: 'waiting', problem: null, claimedAt: null },
    )
    .where('id', '=', id)
    .execute()
  await ctx.live('purchasing')
  return { ok: true as const }
}

interface Chosen {
  readLine?: number | null | undefined
  account: string
  ingredientId?: string | null | undefined
  qty?: number | null | undefined
}

/**
 * A person checked the draft and saved the bill. The draft is used up, and what they chose for each wording is
 * remembered for the next bill of this supplier.
 */
export async function useDraft(
  ctx: Ctx,
  draftId: string,
  bill: { id: string; supplierId: string; lines: readonly Chosen[] },
): Promise<{ fileId: string | null; einvoiceId: string | null }> {
  const row = await draftsOf(ctx).where('id', '=', draftId).forUpdate().executeTakeFirst()
  if (!row) throw notFound('Draft')
  if (row.status === 'posted') throw conflict('draft_used', 'This bill was already saved')
  if (row.status !== 'ready')
    throw conflict('draft_not_ready', 'This bill has not been read, or was thrown away')
  await ctx.tx
    .updateTable('purchasing.billDraft')
    .set({ status: 'posted', billId: bill.id })
    .where('id', '=', draftId)
    .execute()
  const reading = row.reading as ReadBill | null
  for (const line of bill.lines) {
    const read =
      line.readLine === null || line.readLine === undefined ? undefined : reading?.lines[line.readLine]
    const key = read ? textKey(read.text) : ''
    if (!read || !key) continue
    const perUnit =
      line.qty && read.quantity && read.quantity > 0 ? Math.round(line.qty / read.quantity) : null
    const values = {
      account: line.account,
      ingredientId: line.account === 'stock' ? (line.ingredientId ?? null) : null,
      perUnitQty: perUnit,
    }
    await ctx.tx
      .insertInto('purchasing.lineAlias')
      .values({
        id: sql<string>`platform.stable_id('purchasing.line_alias', ${ctx.companyId}::text, ${bill.supplierId}::text, ${key}::text)`,
        companyId: ctx.companyId,
        supplierId: bill.supplierId,
        textKey: key,
        ...values,
      })
      .onConflict((c) => c.columns(['companyId', 'supplierId', 'textKey']).doUpdateSet(values))
      .execute()
  }
  await ctx.live('purchasing')
  return { fileId: row.fileId, einvoiceId: row.einvoiceId }
}

type Who = { companyId: string; branchId: string | null; actor: typeof SYSTEM_ACTOR }
type Saved = {
  status: 'waiting' | 'ready' | 'failed'
  problem?: string | null
  reading?: ReadBill
  reader?: string
}

const RETRY_MS = 30_000
const STALE_MS = 10 * 60_000

/** The company's language model, for a bill the server could not read by itself. */
async function readWithModel(services: Services, who: Who, document: BillDocument): Promise<ReadBill> {
  const text = /^text\//.test(document.mime)
  const answer = await askModel(services, who, 'bill.read', {
    instructions: BILL_INSTRUCTIONS,
    text: text ? document.data.toString('utf8') : 'Read this bill.',
    files: text ? [] : [document],
    schema: BILL_SCHEMA,
    practice: practiceBillAnswer,
  })
  return billFromAnswer(answer)
}

/**
 * A PDF's own text is read on this server, for nothing. Only when that finds no lines is the file sent to the
 * company's model. A photo or PDF that neither can read is still opened for the person to type from.
 */
async function readHereFirst(
  services: Services,
  who: Who,
  document: BillDocument,
  save: (change: Saved) => Promise<unknown>,
) {
  const readable = HERE.test(document.mime)
  const own = readable ? await fileReader.read(document) : null
  const model = own?.lines.length
    ? false
    : await runAs(services, who, async (ctx) => (await aiProblem(ctx)) === null)
  if (model) {
    try {
      const reading = await readWithModel(services, who, document)
      await save({ status: 'ready', reading, reader: 'model' })
      return
    } catch (error) {
      if (!(error instanceof AiError || error instanceof ReadError)) throw error
      if (!own) throw new ReadError(error.code)
    }
  }
  if (own) await save({ status: 'ready', reading: own, reader: 'file' })
  else await save({ status: 'failed', problem: 'not_connected' })
}

/** Reads the oldest waiting bill. The reading itself is done outside any transaction: it takes a while. */
async function readNext(services: Services): Promise<boolean> {
  const now = services.clock.now()
  const claimed = await withSystem(services.db, async (tx) => {
    const row = await tx
      .selectFrom('purchasing.billDraft')
      .select(['id', 'companyId', 'branchId', 'fileId', 'fileMime'])
      .where('status', '=', 'waiting')
      .where((eb) =>
        eb.or([
          eb('claimedAt', 'is', null),
          eb('claimedAt', '<', new Date(now.getTime() - RETRY_MS).toISOString()),
        ]),
      )
      .orderBy('createdAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!row) return null
    await tx
      .updateTable('purchasing.billDraft')
      .set({ status: 'reading', claimedAt: now.toISOString() })
      .where('id', '=', row.id)
      .execute()
    return row
  })
  if (!claimed) return false
  const who = { companyId: claimed.companyId, branchId: claimed.branchId, actor: SYSTEM_ACTOR }
  const save = (change: Saved) =>
    runAs(services, who, async (ctx) => {
      await ctx.tx
        .updateTable('purchasing.billDraft')
        .set({
          status: change.status,
          problem: change.problem ?? null,
          ...(change.reading ? { reading: json(change.reading), reader: change.reader ?? null } : {}),
        })
        .where('id', '=', claimed.id)
        .where('status', '=', 'reading')
        .execute()
      await ctx.live('purchasing')
    })
  try {
    let document: BillDocument
    try {
      document = { data: await services.files.read(claimed.fileId ?? ''), mime: claimed.fileMime ?? '' }
    } catch {
      // A venue's picture may still be on its way to the cloud. Wait a while and try again.
      await save({ status: 'waiting' })
      return true
    }
    // The company's reading service if one is set up, otherwise only what the file itself says.
    const account = await runAs(services, who, async (ctx) => {
      const found = (await readerReady(ctx)) ? await accountOf(ctx) : undefined
      if (!found) return { provider: 'file', reader: fileReader }
      const [key = ''] = await ctx.unseal(found.sealedKey ? [found.sealedKey] : [])
      return {
        provider: found.provider,
        reader: found.provider === 'test' ? practiceReader : claudeReader(key),
      }
    })
    if (account.provider === 'file') {
      await readHereFirst(services, who, document, save)
      return true
    }
    const reading = await account.reader.read(document)
    await save({ status: 'ready', reading, reader: account.provider })
  } catch (error) {
    services.log.warn({ err: error, draft: claimed.id }, 'A bill could not be read')
    await save({ status: 'failed', problem: error instanceof ReadError ? error.code : 'unreachable' })
  }
  return true
}

/** Reads what waits, if this server is the one that does it: the cloud, or a venue that has none. */
export async function readWaitingBills(services: Services): Promise<void> {
  if (await followsCloud(services)) return
  await withSystem(services.db, (tx) =>
    tx
      .updateTable('purchasing.billDraft')
      .set({ status: 'failed', problem: 'unreachable' })
      .where('status', '=', 'reading')
      .where('claimedAt', '<', new Date(services.clock.now().getTime() - STALE_MS).toISOString())
      .execute(),
  )
  for (let i = 0; i < 20; i++) {
    if (!(await readNext(services))) break
  }
}
