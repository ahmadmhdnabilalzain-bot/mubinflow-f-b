import type { HealthCheck } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { getDevice } from '../../identity/index.ts'
import { BRIDGE_SILENT_SECONDS } from './hardware.ts'

/** What the health page says about printers, the card terminal and the computer that reaches them. */

const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name).join(', ')
const check = (
  key: string,
  level: HealthCheck['level'],
  code: string,
  params: HealthCheck['params'] = {},
): HealthCheck => ({ key, level, code, params })

/** The computers that print. One that was disconnected is no longer asked about. */
async function bridges(ctx: Ctx): Promise<{ name: string; online: boolean }[]> {
  const known = await ctx.tx.selectFrom('devices.bridge').select(['id', 'label', 'seenAt']).execute()
  const found: { name: string; online: boolean }[] = []
  for (const bridge of known) {
    const device = await getDevice(ctx, bridge.id)
    if (!device) continue
    const heard = bridge.seenAt ? ctx.now.getTime() - Date.parse(bridge.seenAt) : Number.POSITIVE_INFINITY
    found.push({ name: bridge.label ?? device.name, online: heard < BRIDGE_SILENT_SECONDS * 1_000 })
  }
  return found
}

export async function hardwareHealth(ctx: Ctx): Promise<HealthCheck[]> {
  const things = await ctx.tx
    .selectFrom('devices.peripheral')
    .select(['kind', 'name', 'status', 'connection'])
    .where('archivedAt', 'is', null)
    .orderBy('name')
    .execute()
  const printers = things.filter((t) => t.kind === 'printer')
  const terminals = things.filter((t) => t.kind === 'terminal' && t.connection !== 'test')
  const checks: HealthCheck[] = []

  if (printers.length === 0) checks.push(check('printers', 'off', 'none'))
  else {
    const down = printers.filter((p) => ['offline', 'no_paper', 'cover_open'].includes(p.status))
    const low = printers.filter((p) => p.status === 'paper_low')
    const failed = await ctx.tx
      .selectFrom('devices.job')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('state', 'in', ['failed', 'unsure'])
      .where('dismissedAt', 'is', null)
      .executeTakeFirstOrThrow()
    if (down.length > 0) checks.push(check('printers', 'bad', 'down', { names: names(down) }))
    else if (Number(failed.count) > 0)
      checks.push(check('printers', 'warn', 'unprinted', { count: Number(failed.count) }))
    else if (low.length > 0) checks.push(check('printers', 'warn', 'paper_low', { names: names(low) }))
    else checks.push(check('printers', 'ok', 'ready', { count: printers.length }))
  }

  if (terminals.length > 0) {
    const down = terminals.filter((t) => t.status === 'offline')
    checks.push(
      down.length > 0
        ? check('terminal', 'bad', 'away', { names: names(down) })
        : check('terminal', 'ok', 'ready'),
    )
  }

  const computers = await bridges(ctx)
  const away = computers.filter((c) => !c.online)
  const needed = things.some((t) => t.connection !== 'test')
  if (away.length > 0) checks.push(check('bridge', 'bad', 'away', { names: names(away) }))
  else if (computers.length > 0) checks.push(check('bridge', 'ok', 'connected', { names: names(computers) }))
  else if (needed) checks.push(check('bridge', 'bad', 'missing'))
  return checks
}
