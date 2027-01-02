import { statfs } from 'node:fs/promises'
import path from 'node:path'
import type { Health, HealthCheck, VenueHealth } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { extraChecks } from '../../../platform/health-checks.ts'
import { linkedBranch, venueLink, venueServers } from '../../sync/index.ts'
import {
  backupCheck,
  certificateCheck,
  clockCheck,
  cloudCheck,
  copyCheck,
  databaseCheck,
  diskCheck,
  diskEncryptionCheck,
  drillCheck,
  restoreTestCheck,
  updateCheck,
} from '../domain/checks.ts'
import { latestRuns } from '../infrastructure/runs.ts'
import { watch } from './watch.ts'

async function measureDatabase(ctx: Ctx): Promise<HealthCheck> {
  const started = performance.now()
  const { rows } = await sql<{ size: number }>`
    select pg_database_size(current_database())::float8 as size`.execute(ctx.tx)
  return databaseCheck(performance.now() - started, rows[0]?.size ?? 0)
}

/** The disk that holds the data folder, which need not exist before the first file is stored. */
async function measureDisk(directory: string): Promise<HealthCheck | null> {
  const disk = await statfs(directory).catch(() => null)
  if (disk) return diskCheck(disk.bavail * disk.bsize, disk.blocks * disk.bsize)
  const parent = path.dirname(directory)
  return parent === directory ? null : measureDisk(parent)
}

async function newestRecord(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('platform.audit')
    .select((eb) => eb.fn.max('at').as('at'))
    .executeTakeFirst()
  return row?.at == null ? null : new Date(String(row.at)).toISOString()
}

/** What this computer can say about itself. */
async function ownChecks(ctx: Ctx): Promise<HealthCheck[]> {
  const { config } = ctx.services
  const isVenue = config.nodeKind === 'venue'
  // A cloud that somebody else looks after says nothing about its machine to the companies on it.
  if (!isVenue && !config.statusDir) return []
  const link = await linkedBranch(ctx)
  const checks: (HealthCheck | null)[] = [
    await measureDatabase(ctx),
    await measureDisk(config.dataDir),
    clockCheck(link?.clockSkewMs ?? null, await newestRecord(ctx), ctx.now),
  ]
  if (config.statusDir) {
    const runs = await latestRuns(ctx, link?.branchId ?? null)
    checks.push(
      backupCheck(runs.backup, ctx.now),
      restoreTestCheck(runs.restore_test, ctx.now),
      drillCheck(runs.drill, ctx.now),
      copyCheck(runs.copy, ctx.now, link !== null),
      updateCheck(runs.update),
      certificateCheck(runs.certificate, ctx.now),
      diskEncryptionCheck(config.diskEncrypted),
    )
  }
  if (isVenue) checks.push(cloudCheck(await venueLink(ctx.services, ctx), ctx.now))
  for (const extra of extraChecks()) checks.push(...(await extra(ctx)))
  return checks.filter((c) => c !== null)
}

async function venues(ctx: Ctx): Promise<VenueHealth[]> {
  if (ctx.services.config.nodeKind !== 'cloud') return []
  const found: VenueHealth[] = []
  for (const venue of await venueServers(ctx)) {
    const runs = await latestRuns(ctx, venue.branchId)
    const reported = [
      backupCheck(runs.backup, ctx.now),
      restoreTestCheck(runs.restore_test, ctx.now),
      drillCheck(runs.drill, ctx.now),
      copyCheck(runs.copy, ctx.now, true),
      updateCheck(runs.update),
    ]
    found.push({
      branchId: venue.branchId,
      name: venue.name,
      online: venue.online,
      lastSeenAt: venue.lastSeenAt,
      checks: [
        cloudCheck(
          {
            state: venue.state === 'live' ? 'live' : 'copying',
            online: venue.online,
            unsent: 0,
            lastSeenAt: venue.lastSeenAt,
          },
          ctx.now,
        ),
        clockCheck(venue.clockSkewMs, null, ctx.now),
        ...reported,
      ],
    })
  }
  return found
}

export async function health(ctx: Ctx): Promise<Health> {
  // The page answers with what the tools have written up to now, not up to the last round of the schedule.
  await watch(ctx)
  return {
    isVenueServer: ctx.services.config.nodeKind === 'venue',
    checks: await ownChecks(ctx),
    venues: await venues(ctx),
  }
}
