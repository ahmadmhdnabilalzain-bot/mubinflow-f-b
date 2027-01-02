import type { Problem } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { updateTakenBack } from '../../upkeep/index.ts'
import type { Account } from './account.ts'
import { activeGrant } from './support.ts'

const HOUR = 3_600_000
const SILENT_HOURS = 1
const BACKUP_DAYS = 2
const CLOCK_MINUTES = 5

export interface Server {
  branchId: string
  name: string
  version: string | null
  state: string
  lastSeenAt: string | null
  waitingChanges: number
  lastError: string | null
  clockSkewMs: number | null
  pairedAt: string | null
  lastBackupAt: string | null
  lastBackupOk: boolean | null
  lastGoodBackupAt: string | null
}

/** The venue servers of the company, with their latest backup. */
export async function servers(ctx: Ctx): Promise<Server[]> {
  const peers = await ctx.tx
    .selectFrom('platform.syncPeer')
    .selectAll()
    .where('kind', '=', 'venue')
    .where('revokedAt', 'is', null)
    .where('state', 'not in', ['waiting', 'replaced'])
    .execute()
  if (peers.length === 0) return []
  const waiting = await ctx.tx
    .selectFrom('platform.syncWaiting')
    .select(['peerId', (eb) => eb.fn.countAll<number>().as('count')])
    .groupBy('peerId')
    .execute()
  const reports = await ctx.tx
    .selectFrom('operator.backupReport')
    .select(['branchId', 'at', 'ok'])
    .orderBy('at', 'desc')
    .limit(500)
    .execute()
  return peers.map((p) => {
    const own = reports.filter((r) => r.branchId === p.branchId)
    return {
      branchId: p.branchId ?? '',
      name: p.name,
      version: p.version,
      state: p.state,
      lastSeenAt: p.lastSeenAt,
      waitingChanges: Number(waiting.find((w) => w.peerId === p.id)?.count ?? 0),
      lastError: p.lastError,
      clockSkewMs: p.clockSkewMs,
      pairedAt: p.pairedAt,
      lastBackupAt: own[0]?.at ?? null,
      lastBackupOk: own[0]?.ok ?? null,
      lastGoodBackupAt: own.find((r) => r.ok)?.at ?? null,
    }
  })
}

/** What somebody at the seller should look at, before the customer has to call. */
export async function problems(
  ctx: Ctx,
  venues: Server[],
  branchNames: Map<string, string>,
  account: Account | null,
): Promise<Problem[]> {
  const found: Problem[] = []
  const now = ctx.now.getTime()
  const older = (at: string | null, ms: number) => !at || now - Date.parse(at) > ms
  const ours = process.env.MF_VERSION
  for (const server of venues) {
    const add = (code: Problem['code']) =>
      found.push({ code, branchName: branchNames.get(server.branchId) ?? null })
    if (older(server.lastSeenAt, SILENT_HOURS * HOUR)) add('server_silent')
    if (server.waitingChanges > 0) add('server_behind')
    if (server.lastError) add('server_error')
    if (Math.abs(server.clockSkewMs ?? 0) > CLOCK_MINUTES * 60_000) add('server_clock')
    if (ours && server.version && server.version !== ours) add('server_old')
    if (await updateTakenBack(ctx, server.branchId)) add('update_failed')
    if (server.lastBackupOk === false) add('backup_failed')
    else if (
      older(server.pairedAt, BACKUP_DAYS * 24 * HOUR) &&
      older(server.lastGoodBackupAt, BACKUP_DAYS * 24 * HOUR)
    ) {
      add('backup_missing')
    }
  }
  const any = (code: Problem['code']) => found.push({ code, branchName: null })
  if (await activeGrant(ctx)) any('help_asked')
  const dayAgo = new Date(now - 24 * HOUR).toISOString()
  const failedJob = await ctx.tx
    .selectFrom('platform.jobRun')
    .select('id')
    .where('status', '=', 'failed')
    .where('updatedAt', '>', dayAgo)
    .limit(1)
    .executeTakeFirst()
  if (failedJob) any('jobs_failing')
  const stuck = await ctx.tx
    .selectFrom('platform.eventDelivery')
    .select('id')
    .where('status', '=', 'dead')
    .limit(1)
    .executeTakeFirst()
  if (stuck) any('events_stuck')
  const clash = await ctx.tx
    .selectFrom('platform.syncConflict')
    .select('id')
    .where('resolvedAt', 'is', null)
    .limit(1)
    .executeTakeFirst()
  if (clash) any('changes_clashed')
  if (account?.reason === 'payment_late') any('payment_late')
  // "Limited soon" is also said of a late payment, which has a line of its own above.
  const onTrial = account?.reason === 'trial' || account?.reason === 'trial_ended'
  if (onTrial && account.warnings.some((w) => w.code === 'trial_ends' || w.code === 'limited_soon')) {
    any('trial_ending')
  }
  if (account && account.level !== 'full' && account.level !== 'paused') any('account_limited')
  return found
}
