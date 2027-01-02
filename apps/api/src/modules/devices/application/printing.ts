import type { Channel, EventPayload, LabelInput, PaperReport, PrintRoute } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { barcodeOfItem } from '../../catalog/index.ts'
import { getBranch } from '../../identity/index.ts'
import {
  listStations,
  type PrintedLine,
  type PrintedTicket,
  receiptToken,
  ticketIdsOfLines,
  ticketsForPrint,
} from '../../ordering/index.ts'
import { creditNoteReceipt, receiptDocument } from '../../tax/index.ts'
import {
  bagLabelRows,
  labelRows,
  offerRows,
  receiptRows,
  reportRows,
  type TicketKind,
  testRows,
  ticketRows,
} from '../domain/documents.ts'
import { printerForTill, printersFor } from '../domain/routing.ts'
import { words } from '../infrastructure/words.ts'
import { type PeripheralRow, rowsOfBranch } from './hardware.ts'
import { type Doc, jobRow, queue, retryJob } from './jobs.ts'

type Printer = PeripheralRow & { routes: PrintRoute[] }

const printers = async (ctx: Ctx): Promise<Printer[]> =>
  (await rowsOfBranch(ctx)).filter((p) => p.kind === 'printer') as Printer[]

/**
 * Kitchen printers, including those named on a station in the kitchen settings: a station's printer name or address
 * stands for a route to it, and its backup printer for a spare.
 */
async function kitchenPrinters(ctx: Ctx): Promise<Printer[]> {
  const list = await printers(ctx)
  const stations = await listStations(ctx)
  const named = (value: string | null) =>
    value
      ? list.find((p) => [p.name, p.address].some((v) => v.toLowerCase() === value.trim().toLowerCase()))
      : undefined
  return list.map((printer) => {
    const routes = [...printer.routes]
    let spareId = printer.spareId
    for (const station of stations) {
      if (named(station.printer)?.id !== printer.id) continue
      routes.push({
        use: 'kitchen',
        stationIds: [station.id],
        areas: [],
        channels: [],
        tillIds: [],
        copies: 1,
      })
      spareId ??= named(station.backupPrinter)?.id ?? null
    }
    return { ...printer, routes, spareId }
  })
}

const routedTo = (list: Printer[], ticket: PrintedTicket, line: PrintedLine) =>
  printersFor(list, {
    use: 'kitchen',
    stationId: ticket.stationId,
    area: line.area,
    channel: ticket.channel as Channel,
  })

const headOf = (ticket: PrintedTicket, at: string) => ({ ...ticket, at })

const ticketTitle = (ticket: PrintedTicket) =>
  [`#${ticket.orderNumber}`, ticket.tableNames.join(' + ') || ticket.customerName, ticket.stationName]
    .filter(Boolean)
    .join(' · ')

function ticketDoc(ctx: Ctx, ticket: PrintedTicket, lines: PrintedLine[], kind: 'new' | 'warned'): Doc {
  return {
    rows: ticketRows(headOf(ticket, ticket.firedAt ?? ctx.now.toISOString()), lines, { kind }, words),
    lineIds: lines.map((l) => l.lineId),
    allergies: ticket.allergies,
  }
}

/**
 * Warns the printers that already have a ticket of an allergy that was not on it. A screen shows it by itself; paper
 * does not change.
 */
export async function printAllergyWarning(
  ctx: Ctx,
  payload: EventPayload<'ordering.allergy_told'>,
): Promise<void> {
  const list = await kitchenPrinters(ctx)
  if (list.length === 0) return
  for (const ticketId of [...payload.ticketIds].sort()) await ctx.lock(`devices.ticket:${ticketId}`)
  for (const ticket of await ticketsForPrint(ctx, payload.ticketIds)) {
    const printed = await ctx.tx
      .selectFrom('devices.job')
      .select(['peripheralId', 'doc'])
      .where('refId', '=', ticket.id)
      .where('kind', '=', 'ticket')
      .where('state', '<>', 'cancelled')
      .execute()
    for (const printer of list) {
      const own = printed.filter((j) => j.peripheralId === printer.id).map((j) => j.doc as Doc)
      const known = new Set(own.flatMap((d) => d.allergies ?? []))
      if (own.length === 0 || ticket.allergies.every((a) => known.has(a))) continue
      const ids = new Set(own.flatMap((d) => d.lineIds ?? []))
      const lines = ticket.lines.filter((l) => !l.cancelled && ids.has(l.lineId))
      if (lines.length === 0) continue
      await queue(ctx, {
        peripheralId: printer.id,
        kind: 'ticket',
        title: ticketTitle(ticket),
        sourceKey: `allergy:${ticket.id}:${printer.id}:${[...ticket.allergies].sort().join()}`,
        doc: ticketDoc(ctx, ticket, lines, 'warned'),
        refId: ticket.id,
      })
    }
  }
}

/** Tries a job again. Kitchen paper is written afresh, so that it warns of what is known now. */
export async function printAgain(ctx: Ctx, id: string, printerId?: string | null) {
  const job = await jobRow(ctx, id)
  const doc = job?.kind === 'ticket' ? (job.doc as Doc | null) : null
  let fresh: Doc | undefined
  if (doc?.lineIds && job?.refId) {
    const [ticket] = await ticketsForPrint(ctx, [job.refId])
    const ids = new Set(doc.lineIds)
    const lines = ticket?.lines.filter((l) => !l.cancelled && ids.has(l.lineId)) ?? []
    // With nothing left to make, the old page is all there is to repeat.
    if (ticket && lines.length > 0) fresh = { ...doc, ...ticketDoc(ctx, ticket, lines, 'new') }
  }
  return retryJob(ctx, id, printerId, fresh)
}

/** Kitchen paper for tickets that may be cooked now: one page for each printer, with the dishes that go to it. */
export async function printFiredTickets(
  ctx: Ctx,
  payload: EventPayload<'ordering.tickets_fired'>,
): Promise<void> {
  const list = await kitchenPrinters(ctx)
  if (list.length === 0) return
  for (const ticketId of [...payload.ticketIds].sort()) await ctx.lock(`devices.ticket:${ticketId}`)
  for (const ticket of await ticketsForPrint(ctx, payload.ticketIds)) {
    const pages = new Map<Printer, { lines: PrintedLine[]; copies: number }>()
    for (const line of ticket.lines.filter((l) => !l.cancelled)) {
      for (const { printer, copies } of routedTo(list, ticket, line)) {
        const page = pages.get(printer) ?? { lines: [], copies: 1 }
        page.lines.push(line)
        page.copies = Math.max(page.copies, copies)
        pages.set(printer, page)
      }
    }
    for (const [printer, { lines, copies }] of pages) {
      const doc: Doc = {
        ...ticketDoc(ctx, ticket, lines, 'new'),
        cancelledSeen: ticket.lines.flatMap((l) => l.cancelledAt ?? []),
      }
      for (let copy = 1; copy <= copies; copy++) {
        await queue(ctx, {
          peripheralId: printer.id,
          kind: 'ticket',
          title: ticketTitle(ticket),
          sourceKey: `ticket:${ticket.id}:${printer.id}:${copy}`,
          doc,
          refId: ticket.id,
        })
      }
    }
  }
}

/**
 * Tells the printers that got a ticket what no longer has to be made. One slip covers everything cancelled from a ticket
 * at the same moment, although each line is announced on its own. A ticket that never printed needs no slip.
 */
export async function printCancellation(
  ctx: Ctx,
  payload: EventPayload<'ordering.line_voided'>,
): Promise<void> {
  const ticketIds = await ticketIdsOfLines(ctx, [payload.line.lineId])
  if (ticketIds.length === 0) return
  for (const ticketId of ticketIds) await ctx.lock(`devices.ticket:${ticketId}`)
  const list = await kitchenPrinters(ctx)
  for (const ticket of await ticketsForPrint(ctx, ticketIds)) {
    const moment = ticket.lines.find((l) => l.lineId === payload.line.lineId)?.cancelledAt
    if (!moment) continue
    const printed = await ctx.tx
      .selectFrom('devices.job')
      .select(['peripheralId', 'sourceKey', 'doc'])
      .where('refId', '=', ticket.id)
      .where('kind', '=', 'ticket')
      .where('state', '<>', 'cancelled')
      .execute()
    // A ticket made after the cancellation never showed the dish.
    const first = printed.filter(
      (j) => j.sourceKey?.startsWith('ticket:') && !(j.doc as Doc).cancelledSeen?.includes(moment),
    )
    for (const peripheralId of new Set(first.map((j) => j.peripheralId))) {
      const printer = list.find((p) => p.id === peripheralId)
      if (!printer) continue
      // A spare that took over a ticket has no route for it, so it gets the whole ticket's changes.
      const mine = (line: PrintedLine) => {
        const targets = routedTo(list, ticket, line).map((t) => t.printer.id)
        return targets.includes(printer.id) || !targets.some((id) => first.some((j) => j.peripheralId === id))
      }
      const gone = ticket.lines.filter((l) => l.cancelledAt === moment && mine(l))
      if (gone.length === 0) continue
      const still = ticket.lines.filter((l) => !l.cancelled && mine(l))
      const type: TicketKind = {
        kind: still.length ? 'change' : 'cancelled',
        still,
        reason: payload.reason,
        made: payload.made,
      }
      await queue(ctx, {
        peripheralId: printer.id,
        kind: 'ticket',
        title: ticketTitle(ticket),
        sourceKey: `cancel:${ticket.id}:${printer.id}:${moment}`,
        doc: { rows: ticketRows(headOf(ticket, moment), gone, type, words) },
        refId: ticket.id,
      })
    }
  }
}

export interface ReceiptRequest {
  invoiceId?: string | null
  creditNoteId?: string | null
  /** The till asking, so that its own printer is used. */
  tillId?: string | null
  /** Opens the drawer with this receipt, for cash. */
  openDrawer?: boolean
}

const tillOf = (ctx: Ctx, tillId?: string | null) => tillId ?? ctx.actor.deviceId

const documentOf = (ctx: Ctx, request: ReceiptRequest) => {
  const id = request.invoiceId ?? request.creditNoteId
  if (!id) throw invalid('nothing_to_print', 'Say which invoice')
  return request.invoiceId ? receiptDocument(ctx, request.invoiceId) : creditNoteReceipt(ctx, id)
}

/**
 * What a person asks to print. Whoever may only print gets the receipts of the current trading day, as a guest at the
 * counter asks for them. Older ones are part of the books and need tax.view.
 */
export async function allowReceipt(ctx: Ctx, request: ReceiptRequest): Promise<void> {
  if (ctx.can('tax.view')) return
  const document = await documentOf(ctx, request)
  const { closingHour } = await getBranch(ctx, ctx.branch)
  if (document.businessDay !== businessDay(ctx.now, closingHour)) await ctx.allow('tax.view')
}

/** Puts an invoice or credit note on the receipt printer. No printer set up: the caller uses the browser's printing. */
export async function printReceipt(ctx: Ctx, request: ReceiptRequest): Promise<{ jobIds: string[] }> {
  const document = await documentOf(ctx, request)
  const id = document.id
  const found = printerForTill(await printers(ctx), 'receipt', tillOf(ctx, request.tillId))
  if (!found) return { jobIds: [] }
  await ctx.lock(`devices.receipt:${id}`)
  // Also a copy while the first print still waits, not only once it came out.
  const earlier = await ctx.tx
    .selectFrom('devices.job')
    .select('id')
    .where('refId', '=', id)
    .where('kind', '=', 'receipt')
    .where('state', '<>', 'cancelled')
    .executeTakeFirst()
  const copy = document.copy || earlier !== undefined
  // The guest's own copy on their phone. A credit note has no such page.
  const link =
    document.type === 'invoice' ? `${ctx.services.guestUrl()}/receipt/${await receiptToken(ctx, id)}` : null
  const rows = receiptRows(document, words, link)
  const drawer = request.openDrawer === true && found.printer.drawer
  const jobIds: string[] = []
  for (let n = 0; n < found.copies; n++) {
    jobIds.push(
      await queue(ctx, {
        peripheralId: found.printer.id,
        kind: 'receipt',
        title: document.number,
        doc: { rows, openDrawer: drawer && n === 0 },
        refId: id,
        copy: copy || n > 0,
      }),
    )
  }
  if (drawer) await logDrawer(ctx, found.printer, 'sale', { invoice: document.number })
  else if (request.openDrawer) await openDrawer(ctx, { reason: 'sale', tillId: request.tillId ?? null })
  return { jobIds }
}

/** A report from another module, such as a shift report. The key makes a second call print nothing new. */
export async function printReport(
  ctx: Ctx,
  input: {
    report: PaperReport
    key?: string | null
    tillId?: string | null
    /** A code that is printed where a row says {secret}. Kept sealed, and only until then. */
    secret?: { value: string; until: Date }
  },
): Promise<{ jobIds: string[] }> {
  const found =
    printerForTill(await printers(ctx), 'report', tillOf(ctx, input.tillId)) ??
    printerForTill(await printers(ctx), 'receipt', tillOf(ctx, input.tillId))
  if (!found) return { jobIds: [] }
  const id = await queue(ctx, {
    peripheralId: found.printer.id,
    kind: 'report',
    title: input.report.title.en,
    sourceKey: input.key ? `report:${input.key}` : null,
    doc: {
      rows: reportRows(input.report, ctx.now.toISOString()),
      ...(input.secret
        ? { sealed: { value: await ctx.seal(input.secret.value), until: input.secret.until.toISOString() } }
        : {}),
    },
  })
  return { jobIds: [id] }
}

/** One label for each bag of a packed order, on the label printer, or the receipt printer where there is none. */
export async function printBagLabels(ctx: Ctx, payload: EventPayload<'ordering.bag_packed'>): Promise<void> {
  const all = await printers(ctx)
  const found = printerForTill(all, 'label', null) ?? printerForTill(all, 'receipt', null)
  if (!found) return
  for (let bag = 1; bag <= payload.bags; bag++) {
    await queue(ctx, {
      peripheralId: found.printer.id,
      kind: 'label',
      title: `#${payload.orderNumber} ${bag}/${payload.bags}`,
      sourceKey: `bag:${payload.orderId}:${payload.print}:${bag}`,
      doc: { rows: bagLabelRows(payload, bag, words) },
    })
  }
}

export async function printOfferSlip(
  ctx: Ctx,
  payload: EventPayload<'ordering.offer_issued'>,
): Promise<void> {
  const found = printerForTill(await printers(ctx), 'receipt', null)
  if (!found) return
  await queue(ctx, {
    peripheralId: found.printer.id,
    kind: 'report',
    title: `#${payload.orderNumber} ${payload.code}`,
    sourceKey: `offer:${payload.orderId}`,
    doc: { rows: offerRows(payload, words) },
  })
}

export async function printLabel(ctx: Ctx, input: LabelInput): Promise<{ jobIds: string[] }> {
  const all = await printers(ctx)
  const found = printerForTill(all, 'label', ctx.actor.deviceId)
  if (!found) return { jobIds: [] }
  // The number of the item on the scale goes into the barcode, so the till can read weight and item from the label.
  const number = input.plu ?? (input.menuItemId ? await barcodeOfItem(ctx, input.menuItemId) : null)
  const plu = number && /^\d{1,5}$/.test(number) ? number : undefined
  const rows = labelRows({ ...input, ...(plu ? { plu } : {}) }, ctx.now.toISOString(), words)
  const jobIds: string[] = []
  for (let n = 0; n < input.copies; n++) {
    jobIds.push(
      await queue(ctx, { peripheralId: found.printer.id, kind: 'label', title: input.name, doc: { rows } }),
    )
  }
  return { jobIds }
}

async function logDrawer(ctx: Ctx, printer: Printer, reason: string, details: Record<string, unknown> = {}) {
  await ctx.audit('devices.drawer_opened', {
    entity: 'peripheral',
    entityId: printer.id,
    details: { printer: printer.name, reason, ...details },
  })
}

/**
 * Opens the drawer of the till's receipt printer and writes it down. The caller has checked that the person may, and
 * gives the reason. Returns no job when no drawer is connected.
 */
export async function openDrawer(
  ctx: Ctx,
  input: { reason: string; tillId?: string | null; key?: string | null; printerId?: string },
): Promise<{ jobIds: string[] }> {
  const withDrawer = (await printers(ctx)).filter((p) => p.drawer)
  const printer = input.printerId
    ? withDrawer.find((p) => p.id === input.printerId)
    : (printerForTill(withDrawer, 'receipt', tillOf(ctx, input.tillId))?.printer ?? withDrawer[0])
  if (!printer) {
    if (input.printerId) throw invalid('no_drawer', 'No cash drawer is connected to this printer')
    return { jobIds: [] }
  }
  const id = await queue(ctx, {
    peripheralId: printer.id,
    kind: 'drawer',
    title: words('paper.drawer').en,
    sourceKey: input.key ? `drawer:${input.key}` : null,
  })
  await logDrawer(ctx, printer, input.reason)
  return { jobIds: [id] }
}

/** A test page for a printer; a question for a terminal or scale. */
export async function testPeripheral(ctx: Ctx, id: string): Promise<{ jobIds: string[] }> {
  const found = (await rowsOfBranch(ctx)).find((p) => p.id === id)
  if (!found) throw notFound('Printer')
  const kinds = { printer: 'test', scale: 'weigh', terminal: 'terminal_inquiry', pager: 'page' } as const
  const kind = kinds[found.kind as keyof typeof kinds]
  const doc: Doc | undefined =
    kind === 'test'
      ? { rows: testRows(found.name, found.address, ctx.now.toISOString(), words) }
      : kind === 'page'
        ? { buzzer: 1 }
        : undefined
  return {
    jobIds: [await queue(ctx, { peripheralId: id, kind, title: found.name, ...(doc ? { doc } : {}) })],
  }
}

/** Asks the till's scale what is on it. The answer is on the job. */
export async function weigh(ctx: Ctx, tillId?: string | null): Promise<{ jobIds: string[] }> {
  const till = tillOf(ctx, tillId)
  const scales = (await rowsOfBranch(ctx)).filter((p) => p.kind === 'scale')
  const scale = scales.find((s) => till && s.tillId === till) ?? scales.find((s) => s.tillId === null)
  if (!scale) return { jobIds: [] }
  return { jobIds: [await queue(ctx, { peripheralId: scale.id, kind: 'weigh', title: scale.name })] }
}
