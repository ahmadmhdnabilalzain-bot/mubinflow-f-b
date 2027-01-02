import type {
  Bridge,
  FoundPrinter,
  Hardware,
  Peripheral,
  PeripheralInput,
  PrintRoute,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { getDevice, listDevices } from '../../identity/index.ts'

/** A bridge not heard from for this long is taken to be off. It says hello every 20 seconds. */
export const BRIDGE_SILENT_SECONDS = 60

export const rowsOfBranch = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('devices.peripheral')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .orderBy('name')
    .orderBy('id')
    .execute()

export type PeripheralRow = Awaited<ReturnType<typeof rowsOfBranch>>[number]

export const toPeripheral = (r: PeripheralRow): Peripheral => ({
  id: r.id,
  kind: r.kind as Peripheral['kind'],
  name: r.name,
  connection: r.connection as Peripheral['connection'],
  address: r.address,
  bridgeId: r.bridgeId,
  widthDots: r.widthDots as Peripheral['widthDots'],
  cuts: r.cuts,
  drawer: r.drawer,
  spareId: r.spareId,
  tillId: r.tillId,
  provider: r.provider as Peripheral['provider'],
  routes: r.routes as PrintRoute[],
  status: r.status as Peripheral['status'],
  statusAt: r.statusAt,
  lastPrintedAt: r.lastPrintedAt,
})

export async function hardware(ctx: Ctx): Promise<Hardware> {
  const paired = (await listDevices(ctx)).filter((d) => d.pairedAt)
  const devices = paired.filter((d) => d.kind === 'bridge')
  const known = await ctx.tx
    .selectFrom('devices.bridge')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .execute()
  const bridges = devices.map((device): Bridge => {
    const seen = known.find((b) => b.id === device.id)
    const seenAt = seen?.seenAt ?? null
    return {
      id: device.id,
      name: seen?.label ?? device.name,
      version: seen?.version ?? null,
      host: seen?.host ?? null,
      platform: seen?.platform ?? null,
      seenAt,
      online: seenAt !== null && ctx.now.getTime() - Date.parse(seenAt) < BRIDGE_SILENT_SECONDS * 1_000,
      found: (seen?.found as FoundPrinter[] | undefined) ?? [],
    }
  })
  const tills = paired.filter((d) => d.kind === 'till').map(({ id, name }) => ({ id, name }))
  return { tills, peripherals: (await rowsOfBranch(ctx)).map(toPeripheral), bridges }
}

const HOST_PORT = /^[A-Za-z0-9.-]+(:\d{1,5})?$/
// The bridge opens a port and starts programs with what is written here. It holds the same rules (bridge/address.ts).
const PORT =
  /^(COM\d{1,3}|LPT\d|\/dev\/(usb\/lp\d+|lp\d+|rfcomm\d+|tty[A-Za-z0-9._-]+|cu\.[A-Za-z0-9._-]+|serial\/by-(id|path)\/[A-Za-z0-9_+-][A-Za-z0-9._:+-]*))$/i
const PRINTER_NAME = /^[^-\p{Cc}][^\p{Cc}]*$/u

async function check(ctx: Ctx, input: PeripheralInput, id: string | null): Promise<void> {
  if (input.connection === 'network' && !HOST_PORT.test(input.address)) {
    throw invalid('printer_address', 'Write the address like 192.168.1.50 or 192.168.1.50:9100')
  }
  if (input.kind === 'pager' && input.connection === 'system') {
    throw invalid('device_address', 'Choose a port or a printer of the venue computer')
  }
  if (input.connection !== 'test' && !input.address) throw invalid('address_needed', 'Say how to reach it')
  const unfit =
    ((input.connection === 'usb' || input.connection === 'serial') && !PORT.test(input.address)) ||
    (input.connection === 'system' && !PRINTER_NAME.test(input.address))
  if (unfit) throw invalid('device_address', 'Choose a port or a printer of the venue computer')
  // A practice terminal approves payments that nobody made, and a practice printer's pages exist only on screen.
  const practice = input.connection === 'test' || (input.kind === 'terminal' && input.provider === 'test')
  if (practice && ctx.services.config.env === 'production') {
    throw invalid('test_device', 'Practice devices only work on a practice server')
  }
  if (input.kind === 'terminal' && !input.provider)
    throw invalid('provider_needed', 'Choose the card terminal')
  if (input.bridgeId) {
    const bridge = await getDevice(ctx, input.bridgeId)
    if (bridge?.kind !== 'bridge' || bridge.branchId !== ctx.branch) throw notFound('Bridge')
  }
  if (input.tillId) {
    const till = await getDevice(ctx, input.tillId)
    if (!till || till.branchId !== ctx.branch) throw notFound('Till')
  }
  if (input.spareId) {
    const spare = (await rowsOfBranch(ctx)).find((p) => p.id === input.spareId)
    if (spare?.kind !== 'printer' || spare.id === id) {
      throw invalid('spare_printer', 'Choose another printer as the spare')
    }
  }
}

function columns(input: PeripheralInput) {
  const printer = input.kind === 'printer'
  return {
    kind: input.kind,
    name: input.name,
    connection: input.connection,
    address: input.address,
    bridgeId: input.bridgeId,
    widthDots: input.widthDots,
    cuts: input.cuts,
    drawer: printer && input.drawer,
    spareId: printer ? input.spareId : null,
    tillId: printer ? null : input.tillId,
    provider: input.kind === 'terminal' ? input.provider : null,
    routes: json(printer ? input.routes : []),
  }
}

export async function addPeripheral(ctx: Ctx, input: PeripheralInput): Promise<Peripheral> {
  await check(ctx, input, null)
  const row = await ctx.tx
    .insertInto('devices.peripheral')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, ...columns(input) })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('devices.added', { entity: 'peripheral', entityId: row.id, details: { name: input.name } })
  await ctx.live('devices')
  return toPeripheral(row)
}

export async function updatePeripheral(ctx: Ctx, id: string, input: PeripheralInput): Promise<Peripheral> {
  await check(ctx, input, id)
  const row = await ctx.tx
    .updateTable('devices.peripheral')
    .set(columns(input))
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .returningAll()
    .executeTakeFirst()
  if (!row) throw notFound('Printer')
  await ctx.audit('devices.changed', { entity: 'peripheral', entityId: id, details: { name: input.name } })
  await ctx.live('devices')
  return toPeripheral(row)
}

export async function removePeripheral(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('devices.peripheral')
    .set({ archivedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Printer')
  await ctx.tx.updateTable('devices.peripheral').set({ spareId: null }).where('spareId', '=', id).execute()
  await ctx.tx
    .updateTable('devices.job')
    .set({ state: 'cancelled', finishedAt: ctx.now.toISOString() })
    .where('peripheralId', '=', id)
    .where('state', 'in', ['waiting', 'failed'])
    .execute()
  await ctx.audit('devices.removed', { entity: 'peripheral', entityId: id, details: row })
  await ctx.live('devices')
  return { ok: true as const }
}

/** How many printers, drawers' printers, terminals and scales the branch has. For the setup guide. */
export async function countPeripherals(ctx: Ctx): Promise<number> {
  return (await rowsOfBranch(ctx)).length
}

export async function renameBridge(ctx: Ctx, id: string, name: string) {
  const device = await getDevice(ctx, id)
  if (device?.kind !== 'bridge' || device.branchId !== ctx.branch) throw notFound('Bridge')
  await ctx.tx
    .insertInto('devices.bridge')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, label: name })
    .onConflict((c) => c.column('id').doUpdateSet({ label: name }))
    .execute()
  await ctx.live('devices')
  return { ok: true as const }
}
