import type { HealthCheck } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { linkedBranch, venueServers } from '../../sync/index.ts'
import {
  BACKUP_STALE_MS,
  backupCheck,
  copyCheck,
  drillCheck,
  restoreTestCheck,
  updateCheck,
} from '../domain/checks.ts'
import { latestRuns, storeRuns } from '../infrastructure/runs.ts'
import { readStatusLines } from '../infrastructure/status-files.ts'

/** Which alert a failed check raises. Checks not listed are only shown on the health page. */
const ALERTS: Record<string, string> = {
  'backup.never': 'backup_old',
  'backup.old': 'backup_old',
  'backup.failed_always': 'backup_failed',
  'backup.failed': 'backup_failed',
  'restore_test.failed': 'restore_failed',
  'drill.failed': 'restore_failed',
  'copy.failed': 'copy_failed',
  'update.taken_back': 'update_failed',
}

const today = (ctx: Ctx) =>
  new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10)

/** Once a day for as long as it lasts, so it is not forgotten. */
async function alert(ctx: Ctx, kind: string, server: string, params: Record<string, unknown>) {
  await ctx.notify({
    kind: `upkeep.${kind}`,
    severity: 'critical',
    params,
    permission: 'upkeep.view',
    link: '/settings/health',
    dedupeKey: `upkeep.${kind}:${server}:${today(ctx)}`,
  })
}

/** A server that has never made a backup is only late once it has had a night to make one. */
async function hasHadANight(ctx: Ctx): Promise<boolean> {
  const first = await ctx.tx
    .selectFrom('platform.audit')
    .select((eb) => eb.fn.min('at').as('at'))
    .executeTakeFirst()
  return first?.at != null && ctx.now.getTime() - Date.parse(String(first.at)) > BACKUP_STALE_MS
}

/** This server's own backups and updates: reads what the tools wrote and tells the owner what went wrong. */
async function watchOwn(ctx: Ctx, directory: string): Promise<void> {
  const link = await linkedBranch(ctx)
  const branchId = link?.branchId ?? null
  await storeRuns(ctx, await readStatusLines(directory), branchId)
  const runs = await latestRuns(ctx, branchId)
  const checks: HealthCheck[] = [
    backupCheck(runs.backup, ctx.now),
    restoreTestCheck(runs.restore_test, ctx.now),
    drillCheck(runs.drill, ctx.now),
    copyCheck(runs.copy, ctx.now, link !== null),
    updateCheck(runs.update),
  ]
  const server = ctx.services.nodeId
  for (const { key, code, params } of checks) {
    const kind = ALERTS[`${key}.${code}`]
    if (!kind) continue
    if (code === 'never' && !(await hasHadANight(ctx))) continue
    await alert(ctx, kind, server, params)
  }
}

/** On the cloud: a venue server whose last good backup is too old, also when the venue cannot say so itself. */
async function watchVenues(ctx: Ctx): Promise<void> {
  for (const venue of await venueServers(ctx)) {
    if (venue.state !== 'live') continue
    const { backup } = await latestRuns(ctx, venue.branchId)
    const since = backup?.lastOkAt ?? venue.pairedAt
    if (!since || ctx.now.getTime() - Date.parse(since) <= BACKUP_STALE_MS) continue
    await alert(ctx, 'venue_backup_old', venue.id, { name: venue.name, when: since })
  }
}

export async function watch(ctx: Ctx): Promise<void> {
  const { statusDir, nodeKind } = ctx.services.config
  if (statusDir) await watchOwn(ctx, statusDir)
  if (nodeKind === 'cloud') await watchVenues(ctx)
}
