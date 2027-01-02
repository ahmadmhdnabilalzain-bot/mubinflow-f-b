import type { JobKind, PrintJob } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import type { Row } from '../domain/paper.ts'
import { center, space } from '../domain/paper.ts'
import { picture, render } from '../infrastructure/render.ts'
import { words } from '../infrastructure/words.ts'
import { rowsOfBranch } from './hardware.ts'

/** A job nothing has taken or finished after this long is shown as a problem on the till. */
export const STUCK_SECONDS = 20

export interface Doc {
  rows?: Row[]
  /** On a card payment: the till that sent it. */
  tillId?: string | null
  /** On a kitchen ticket: the cancellations it already left out, so no slip follows for them. */
  cancelledSeen?: string[]
  openDrawer?: boolean
  /** On a page job: the buzzer to ring. */
  buzzer?: number
  /** Of a kitchen ticket: its dishes and the allergies it warned of, to print it again as things stand. */
  lineIds?: string[]
  allergies?: string[]
  /** A code that stands at {secret} in the rows, sealed, and until when it may be printed. */
  sealed?: { value: string; until: string }
}

export interface NewJob {
  peripheralId: string
  kind: JobKind
  title: string
  /** The same key is queued once. */
  sourceKey?: string | null
  doc?: Doc
  refId?: string | null
  amountFils?: number
  copy?: boolean
}

/** Puts something in the queue of a bridge. Returns its id, also when it was queued before. */
export async function queue(ctx: Ctx, job: NewJob): Promise<string> {
  const id = ctx.newId()
  const to = await ctx.tx
    .selectFrom('devices.peripheral')
    .select(['kind', 'connection'])
    .where('id', '=', job.peripheralId)
    .executeTakeFirst()
  // A practice printer has no hardware: the page counts as out at once and can be looked at on screen.
  const practice = (to?.kind === 'printer' || to?.kind === 'pager') && to.connection === 'test'
  const inserted = await ctx.tx
    .insertInto('devices.job')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      peripheralId: job.peripheralId,
      kind: job.kind,
      sourceKey: job.sourceKey ?? null,
      title: job.title,
      doc: job.doc ? json(job.doc) : null,
      refId: job.refId ?? null,
      amountFils: job.amountFils ?? null,
      copy: job.copy ?? false,
      queuedAt: ctx.now.toISOString(),
      ...(practice ? { state: 'done' as const, finishedAt: ctx.now.toISOString() } : {}),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!inserted) {
    const before = await ctx.tx
      .selectFrom('devices.job')
      .select('id')
      .where('branchId', '=', ctx.branch)
      .where('sourceKey', '=', job.sourceKey ?? '')
      .executeTakeFirstOrThrow()
    return before.id
  }
  await ctx.live('printing', { id })
  return id
}

export const jobRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('devices.job')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

export type JobRow = NonNullable<Awaited<ReturnType<typeof jobRow>>>

const isStuck = (ctx: Ctx, job: JobRow) =>
  (job.state === 'waiting' || job.state === 'sending') &&
  ctx.now.getTime() - Date.parse(job.queuedAt) > STUCK_SECONDS * 1_000

async function views(ctx: Ctx, rows: JobRow[]): Promise<PrintJob[]> {
  const names = new Map((await rowsOfBranch(ctx)).map((p) => [p.id, p.name]))
  return rows.map((job) => ({
    id: job.id,
    kind: job.kind as JobKind,
    state: job.state as PrintJob['state'],
    title: job.title,
    printerId: job.peripheralId,
    printerName: job.peripheralId ? (names.get(job.peripheralId) ?? null) : null,
    copy: job.copy,
    error: job.error,
    createdAt: job.queuedAt,
    finishedAt: job.finishedAt,
    stuck: isStuck(ctx, job),
  }))
}

const PAPER: JobKind[] = ['ticket', 'receipt', 'report', 'label', 'test', 'drawer', 'page']

// Receipts and shift reports carry the money: someone who only prints, such as a cook, does not see them.
const MONEY: JobKind[] = ['receipt', 'report']

const kindsFor = (ctx: Ctx) =>
  ctx.can('payments.take') || ctx.can('payments.view') ? PAPER : PAPER.filter((k) => !MONEY.includes(k))

/** A job this person may look at or work with. Card payments are never among them: they end at the terminal. */
async function ownJob(ctx: Ctx, id: string): Promise<JobRow> {
  const job = await jobRow(ctx, id)
  // A scale reading is not paper, but the till that asked for it follows and dismisses it.
  if (!job || !(job.kind === 'weigh' || kindsFor(ctx).includes(job.kind as JobKind))) {
    throw notFound('Print job')
  }
  return job
}

/** Problems: what failed, may not have printed, or waits too long. Only of the last day, so old trouble fades. */
export async function listJobs(ctx: Ctx, show: 'problems' | 'recent'): Promise<PrintJob[]> {
  const since = new Date(ctx.now.getTime() - 24 * 3_600_000).toISOString()
  let query = ctx.tx
    .selectFrom('devices.job')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('kind', 'in', kindsFor(ctx))
    .where('queuedAt', '>', since)
    .orderBy('queuedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(show === 'problems' ? 50 : 100)
  if (show === 'problems') {
    const stuck = new Date(ctx.now.getTime() - STUCK_SECONDS * 1_000).toISOString()
    query = query
      .where('dismissedAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('state', 'in', ['failed', 'unsure']),
          eb.and([eb('state', 'in', ['waiting', 'sending']), eb('queuedAt', '<', stuck)]),
        ]),
      )
  }
  return views(ctx, await query.execute())
}

export async function jobView(ctx: Ctx, id: string): Promise<PrintJob & { grams: number | null }> {
  const row = await ownJob(ctx, id)
  const [view] = await views(ctx, [row])
  return { ...(view as PrintJob), grams: row.grams }
}

/** What is added above the rows when a page is a copy or came out of another printer. */
export async function rowsToPrint(ctx: Ctx, job: JobRow, reveal = false): Promise<Row[]> {
  const doc = job.doc as Doc | null
  if (!doc?.rows) return []
  const mark: Row[] = []
  if (job.copy) {
    const copy = words('paper.copy')
    mark.push({ type: 'banner', text: `${copy.en} / ${copy.ar}` }, space)
  }
  const first = job.tried[0]
  if (first) {
    const failed = await ctx.tx
      .selectFrom('devices.peripheral')
      .select('name')
      .where('id', '=', first)
      .executeTakeFirst()
    const note = words('paper.spare')
    const name = failed?.name ?? ''
    mark.push(
      center(note.en.replace('{name}', name), { bold: true }),
      center(note.ar.replace('{name}', name)),
      space,
    )
  }
  return [...mark, ...(await filled(ctx, doc, reveal))]
}

/** The rows with the sealed code in its place. Only paper gets it, and only while it may still be given out. */
async function filled(ctx: Ctx, doc: Doc, reveal: boolean): Promise<Row[]> {
  const rows = doc.rows ?? []
  if (!doc.sealed) return rows
  const open = reveal && doc.sealed.until > ctx.now.toISOString()
  const [value] = open ? await ctx.unseal([doc.sealed.value]) : []
  return JSON.parse(JSON.stringify(rows).replaceAll('{secret}', value ?? '••••')) as Row[]
}

/**
 * Tries again. What may have come out already is printed as a copy, so that nobody cooks or pays twice. A job that
 * never printed moves, one that did stays as it was and a new one is made.
 */
export async function retryJob(ctx: Ctx, id: string, printerId?: string | null, fresh?: Doc) {
  await ctx.lock(`devices.job:${id}`)
  const job = await ownJob(ctx, id)
  // A drawer is opened with a reason that is written down, never by trying an old job again.
  if (job.kind === 'drawer' || job.kind === 'weigh') throw notFound('Print job')
  const printers = await rowsOfBranch(ctx)
  const target = printers.find((p) => p.id === (printerId ?? job.peripheralId) && p.kind === 'printer')
  if (!target) throw notFound('Printer')
  const stuck = isStuck(ctx, job)
  if (job.state === 'sending' && !stuck) throw conflict('printing_now', 'This is being printed right now')
  // Anything a bridge has taken may be on paper already.
  const maybePrinted = job.state === 'done' || job.state === 'unsure' || job.state === 'sending'
  if (!maybePrinted) {
    await ctx.tx
      .updateTable('devices.job')
      .set({
        state: 'waiting',
        peripheralId: target.id,
        error: null,
        claimedBy: null,
        claimedAt: null,
        finishedAt: null,
        dismissedAt: null,
        tried: [],
        attempt: job.attempt + 1,
        queuedAt: ctx.now.toISOString(),
        // Only the first try opens the drawer: it was written down for that moment.
        ...(job.doc ? { doc: json({ ...(fresh ?? (job.doc as Doc)), openDrawer: false }) } : {}),
      })
      .where('id', '=', id)
      .execute()
    await ctx.live('printing', { id })
    return { jobIds: [id] }
  }
  if (job.state !== 'done') await dismissJob(ctx, id)
  const copyId = await queue(ctx, {
    peripheralId: target.id,
    kind: job.kind as JobKind,
    title: job.title,
    doc: { ...(fresh ?? (job.doc as Doc)), openDrawer: false },
    refId: job.refId,
    copy: true,
  })
  await ctx.audit('devices.reprinted', { entity: 'job', entityId: copyId, details: { title: job.title } })
  return { jobIds: [copyId] }
}

export async function dismissJob(ctx: Ctx, id: string) {
  const job = await ownJob(ctx, id)
  // A job still waiting must not come out later, after somebody wrote it by hand.
  const open = job.state === 'waiting' || job.state === 'sending'
  await ctx.tx
    .updateTable('devices.job')
    .set({ dismissedAt: ctx.now.toISOString(), ...(open ? { state: 'cancelled' } : {}) })
    .where('id', '=', id)
    .execute()
  await ctx.live('printing', { id })
  return { ok: true as const }
}

/** A job as it comes off the paper, for screens and the browser's printer. */
export async function jobPicture(ctx: Ctx, id: string) {
  const job = await ownJob(ctx, id)
  const rows = await rowsToPrint(ctx, job)
  if (rows.length === 0) throw notFound('Print job')
  const printer = (await rowsOfBranch(ctx)).find((p) => p.id === job.peripheralId)
  const dots = await render(rows, printer?.widthDots ?? 576)
  return { title: job.title, widthDots: dots.width, png: (await picture(dots)).toString('base64') }
}
