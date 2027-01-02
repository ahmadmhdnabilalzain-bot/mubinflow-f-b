import type { BodyOf, BridgeJob, BridgeResult, devicesApi, PeripheralStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { forbidden, notFound } from '../../../platform/errors.ts'
import { getDevice } from '../../identity/index.ts'
import { markPrinted } from '../../tax/index.ts'
import { drawerOnly, page } from '../domain/escpos.ts'
import { render } from '../infrastructure/render.ts'
import { openedFields, type PeripheralRow, rowsOfBranch } from './hardware.ts'
import { type Doc, type JobRow, jobRow, rowsToPrint } from './jobs.ts'
import { answered } from './terminal.ts'

/** The paired device asking, which must be a bridge: a till must not be able to take the kitchen's tickets. */
async function bridge(ctx: Ctx): Promise<string> {
  const device = ctx.actor.deviceId ? await getDevice(ctx, ctx.actor.deviceId) : null
  if (device?.kind !== 'bridge') throw forbidden('devices.manage')
  return device.id
}

export async function hello(ctx: Ctx, input: BodyOf<typeof devicesApi.bridgeHello>) {
  const id = await bridge(ctx)
  const seen = {
    version: input.version,
    host: input.host,
    platform: input.platform,
    found: json(input.found),
    seenAt: ctx.now.toISOString(),
  }
  await ctx.tx
    .insertInto('devices.bridge')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...seen })
    .onConflict((c) => c.column('id').doUpdateSet(seen))
    .execute()
  await ctx.live('devices', { id })
  return { ok: true as const }
}

async function bytesOf(ctx: Ctx, job: JobRow, printer: PeripheralRow): Promise<Uint8Array | null> {
  if (job.kind === 'drawer') return drawerOnly()
  const doc = job.doc as Doc | null
  if (!doc?.rows) return null
  const dots = await render(await rowsToPrint(ctx, job, true), printer.widthDots)
  return page(dots, { cut: printer.cuts, drawer: (doc.openDrawer ?? false) && printer.drawer })
}

/**
 * Gives the bridge what is waiting for it. Jobs it took before and never reported are given again: it remembers what it
 * already did, so nothing prints twice after a restart or a lost answer.
 */
export async function claimJobs(ctx: Ctx): Promise<{ jobs: BridgeJob[] }> {
  const me = await bridge(ctx)
  const mine = new Map(
    (await rowsOfBranch(ctx)).filter((p) => p.bridgeId === null || p.bridgeId === me).map((p) => [p.id, p]),
  )
  if (mine.size === 0) return { jobs: [] }
  const rows = await ctx.tx
    .selectFrom('devices.job')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('peripheralId', 'in', [...mine.keys()])
    .where((eb) =>
      eb.or([eb('state', '=', 'waiting'), eb.and([eb('state', '=', 'sending'), eb('claimedBy', '=', me)])]),
    )
    .orderBy('queuedAt')
    .orderBy('id')
    .limit(10)
    .forUpdate()
    .skipLocked()
    .execute()
  const jobs: BridgeJob[] = []
  for (const job of rows) {
    const device = mine.get(job.peripheralId as string) as PeripheralRow
    const bytes = await bytesOf(ctx, job, device)
    jobs.push({
      id: job.id,
      attempt: job.attempt,
      kind: job.kind as BridgeJob['kind'],
      connection: device.connection as BridgeJob['connection'],
      address: device.address,
      provider: device.provider,
      bytes: bytes ? Buffer.from(bytes).toString('base64') : null,
      attemptId: job.kind.startsWith('terminal_') ? job.refId : null,
      amountFils: job.amountFils,
      buzzer: job.kind === 'page' ? ((job.doc as Doc | null)?.buzzer ?? null) : null,
      ...(job.kind.startsWith('terminal_')
        ? { fields: await openedFields(ctx, device), testMode: device.testMode }
        : {}),
    })
  }
  if (rows.length) {
    await ctx.tx
      .updateTable('devices.job')
      .set({ state: 'sending', claimedBy: me, claimedAt: ctx.now.toISOString() })
      .where(
        'id',
        'in',
        rows.map((r) => r.id),
      )
      .execute()
  }
  return { jobs }
}

async function noteStatus(ctx: Ctx, id: string, status: PeripheralStatus, printed: boolean) {
  await ctx.tx
    .updateTable('devices.peripheral')
    .set({
      status,
      statusAt: ctx.now.toISOString(),
      ...(printed ? { lastPrintedAt: ctx.now.toISOString() } : {}),
    })
    .where('id', '=', id)
    .execute()
  await ctx.live('devices', { id })
}

/** A page did not come out. The spare printer gets it once; otherwise people are told at once. */
async function failed(ctx: Ctx, job: JobRow, error: string | null): Promise<void> {
  const printers = await rowsOfBranch(ctx)
  const printer = printers.find((p) => p.id === job.peripheralId)
  const tried = [...job.tried, ...(job.peripheralId ? [job.peripheralId] : [])]
  // Opening another printer's drawer helps nobody.
  const spare =
    job.kind === 'drawer'
      ? undefined
      : printers.find((p) => p.id === printer?.spareId && !tried.includes(p.id))
  await ctx.tx
    .updateTable('devices.job')
    .set(
      spare
        ? {
            state: 'waiting',
            peripheralId: spare.id,
            tried,
            error,
            claimedBy: null,
            claimedAt: null,
            attempt: job.attempt + 1,
          }
        : { state: 'failed', error, finishedAt: ctx.now.toISOString() },
    )
    .where('id', '=', job.id)
    .execute()
  await ctx.notify({
    kind: spare ? 'devices.printed_on_spare' : 'devices.print_failed',
    severity: spare ? 'warning' : 'critical',
    permission: 'devices.print',
    params: { printer: printer?.name ?? '', spare: spare?.name ?? '', title: job.title },
    dedupeKey: `devices.failed:${job.id}:${job.peripheralId}`,
  })
}

/** Records how a job went. Saying it twice changes nothing. */
export async function report(ctx: Ctx, id: string, result: BridgeResult) {
  const me = await bridge(ctx)
  await ctx.lock(`devices.job:${id}`)
  const job = await jobRow(ctx, id)
  if (!job || job.claimedBy !== me) throw notFound('Job')
  const ok = { ok: true as const }
  if (job.kind.startsWith('terminal_')) {
    await answered(ctx, job, result)
    return ok
  }
  if (job.state !== 'sending') return ok
  const now = ctx.now.toISOString()
  const done = result.result === 'done'
  if (job.peripheralId) {
    const status = result.status ?? (done ? 'ok' : result.result === 'failed' ? 'offline' : 'unknown')
    await noteStatus(ctx, job.peripheralId, status, done && job.kind !== 'weigh')
  }
  if (result.result === 'failed' && job.kind !== 'weigh') {
    await failed(ctx, job, result.error ?? null)
  } else {
    await ctx.tx
      .updateTable('devices.job')
      .set({
        state: done ? 'done' : result.result === 'unsure' ? 'unsure' : 'failed',
        error: result.error ?? null,
        grams: result.grams ?? null,
        finishedAt: now,
      })
      .where('id', '=', id)
      .execute()
    if (done && job.kind === 'receipt' && job.refId) await markPrinted(ctx, job.refId)
    if (result.result === 'unsure') {
      await ctx.notify({
        kind: 'devices.print_unsure',
        severity: 'warning',
        permission: 'devices.print',
        params: { title: job.title },
        dedupeKey: `devices.unsure:${id}`,
      })
    }
  }
  await ctx.live('printing', { id })
  return ok
}
