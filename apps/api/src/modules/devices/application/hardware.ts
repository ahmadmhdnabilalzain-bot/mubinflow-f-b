import type {
  Bridge,
  FoundPrinter,
  Hardware,
  Peripheral,
  PeripheralInput,
  PrintRoute,
  TerminalMakerInfo,
} from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { getDevice, listDevices } from '../../identity/index.ts'
import { makerNamed, makers, type TerminalMaker } from '../infrastructure/makers.ts'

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

/** Stored fields of a card machine: secret ones sealed, the others as typed. */
const storedFields = (r: PeripheralRow) => r.fields as Record<string, string>

const maker = (r: PeripheralRow) => (r.provider ? makerNamed(r.provider) : undefined)

const shownFields = (r: PeripheralRow) => {
  const secret = new Set(
    maker(r)
      ?.fields.filter((f) => f.secret)
      .map((f) => f.key) ?? [],
  )
  return {
    fields: Object.fromEntries(Object.entries(storedFields(r)).filter(([key]) => !secret.has(key))),
    saved: Object.keys(storedFields(r)).filter((key) => secret.has(key)),
  }
}

/** What was typed in, opened, for the bridge that talks to the machine. Never for a screen or a log. */
export async function openedFields(ctx: Ctx, r: PeripheralRow): Promise<Record<string, string>> {
  const { fields } = shownFields(r)
  const sealed = shownFields(r).saved.map((key) => [key, storedFields(r)[key] as string] as const)
  const opened = await ctx.unseal(sealed.map(([, text]) => text))
  sealed.forEach(([key], index) => {
    fields[key] = opened[index] as string
  })
  return fields
}

/** A live system never offers the practice machine. */
const offered = (ctx: Ctx, m: TerminalMaker) => !m.practice || ctx.services.config.env !== 'production'

const described = (m: TerminalMaker): TerminalMakerInfo => ({
  id: m.id,
  name: m.name,
  fields: m.fields,
  reach: m.reach,
  can: m.can,
  confirmed: m.confirmed,
})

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
  provider: r.provider,
  ...shownFields(r),
  testMode: r.testMode,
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
  return {
    tills,
    screens: paired.filter((d) => d.kind === 'waiter').map(({ id, name }) => ({ id, name })),
    peripherals: (await rowsOfBranch(ctx)).map(toPeripheral),
    bridges,
    makers: makers
      .filter((m) => offered(ctx, m))
      .map(described)
      // By name, the practice machine last.
      .sort(
        (a, b) => Number(a.id === 'test') - Number(b.id === 'test') || a.name.en.localeCompare(b.name.en),
      ),
  }
}

const HOST_PORT = /^[A-Za-z0-9.-]+(:\d{1,5})?$/
// The bridge opens a port and starts programs with what is written here. It holds the same rules (bridge/address.ts).
const PORT =
  /^(COM\d{1,3}|LPT\d|\/dev\/(usb\/lp\d+|lp\d+|rfcomm\d+|tty[A-Za-z0-9._-]+|cu\.[A-Za-z0-9._-]+|serial\/by-(id|path)\/[A-Za-z0-9_+-][A-Za-z0-9._:+-]*))$/i
const PRINTER_NAME = /^[^-\p{Cc}][^\p{Cc}]*$/u

async function check(ctx: Ctx, input: PeripheralInput, id: string | null): Promise<void> {
  if (input.kind === 'terminal' && !(input.provider && makerNamed(input.provider))) {
    throw invalid('provider_needed', 'Choose the card terminal')
  }
  const service = input.kind === 'terminal' && makerNamed(input.provider ?? '')?.reach === 'cloud'
  if (input.connection === 'network' && !service && !HOST_PORT.test(input.address)) {
    throw invalid('printer_address', 'Write the address like 192.168.1.50 or 192.168.1.50:9100')
  }
  if (input.kind === 'pager' && input.connection === 'system') {
    throw invalid('device_address', 'Choose a port or a printer of the venue computer')
  }
  if (input.connection !== 'test' && !input.address && !service)
    throw invalid('address_needed', 'Say how to reach it')
  const unfit =
    ((input.connection === 'usb' || input.connection === 'serial') && !PORT.test(input.address)) ||
    (input.connection === 'system' && !PRINTER_NAME.test(input.address))
  if (unfit) throw invalid('device_address', 'Choose a port or a printer of the venue computer')
  // A practice terminal approves payments that nobody made, and a practice printer's pages exist only on screen.
  // So does a maker's own test side, reached by the box for it or by a test key.
  const practice =
    input.connection === 'test' ||
    (input.kind === 'terminal' &&
      (input.provider === 'test' ||
        input.testMode ||
        Object.values(input.fields).some((value) => /^(sk|rk)_test_/.test(value.trim()))))
  if (practice && ctx.services.config.env === 'production') {
    throw invalid('test_device', 'Practice devices only work on a practice server')
  }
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

/** A card machine's fields: secrets sealed, an empty secret keeps the stored one. */
async function machineFields(ctx: Ctx, input: PeripheralInput, before?: PeripheralRow) {
  if (input.kind !== 'terminal') return {}
  const chosen = makerNamed(input.provider ?? '')
  const kept = before && before.provider === input.provider ? storedFields(before) : {}
  const result: Record<string, string> = {}
  for (const field of chosen?.fields ?? []) {
    const typed = input.fields[field.key]?.trim()
    if (typed && field.options && !field.options.some((o) => o.value === typed)) {
      throw invalid('bad_choice', 'Choose one of the choices offered')
    }
    const value = typed ? (field.secret ? await ctx.seal(typed) : typed) : field.secret ? kept[field.key] : ''
    if (value) result[field.key] = value
    else if (!field.optional) throw invalid('terminal_field_needed', 'Fill in what the card machine needs')
  }
  return result
}

function columns(input: PeripheralInput, fields: Record<string, string>) {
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
    fields: json(fields),
    testMode: input.kind === 'terminal' && input.testMode,
    routes: json(printer ? input.routes : []),
  }
}

export async function addPeripheral(ctx: Ctx, input: PeripheralInput): Promise<Peripheral> {
  await check(ctx, input, null)
  const row = await ctx.tx
    .insertInto('devices.peripheral')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ...columns(input, await machineFields(ctx, input)),
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.audit('devices.added', { entity: 'peripheral', entityId: row.id, details: { name: input.name } })
  await ctx.live('devices')
  return toPeripheral(row)
}

export async function updatePeripheral(ctx: Ctx, id: string, input: PeripheralInput): Promise<Peripheral> {
  await check(ctx, input, id)
  const before = (await rowsOfBranch(ctx)).find((p) => p.id === id)
  const row = await ctx.tx
    .updateTable('devices.peripheral')
    .set(columns(input, await machineFields(ctx, input, before)))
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
