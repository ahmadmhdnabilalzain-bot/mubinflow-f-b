import type { HealthCheck, RunKind } from '@mubinflow/contracts'

/** The rules of a healthy server. Pure: what was measured goes in, what to tell the owner comes out. */

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** "Older than a day", with an hour's grace for the nightly job to finish. */
export const BACKUP_STALE_MS = 25 * HOUR
const RESTORE_TEST_STALE_MS = 3 * DAY
const COPY_STALE_MS = 2 * DAY
/** The drill is monthly: a week's grace for a computer that was off. */
const DRILL_STALE_MS = 38 * DAY
const VENUE_AWAY_BAD_MS = DAY
const GB = 1024 ** 3

/** The newest attempt of one kind, and the newest one that worked. */
export interface Runs {
  last: { ok: boolean; at: string; detail: string; sizeBytes: number | null } | null
  lastOkAt: string | null
}
export type RunsByKind = Partial<Record<RunKind, Runs>>

const NONE: Runs = { last: null, lastOkAt: null }
const check = (
  key: HealthCheck['key'],
  level: HealthCheck['level'],
  code: string,
  params: HealthCheck['params'] = {},
): HealthCheck => ({ key, level, code, params })
const age = (at: string | null, now: Date) => (at ? now.getTime() - Date.parse(at) : Number.POSITIVE_INFINITY)

export function backupCheck(runs: Runs = NONE, now: Date): HealthCheck {
  const { last, lastOkAt } = runs
  if (!last) return check('backup', 'bad', 'never')
  const params: HealthCheck['params'] = lastOkAt ? { when: lastOkAt } : {}
  if (age(lastOkAt, now) > BACKUP_STALE_MS)
    return check('backup', 'bad', lastOkAt ? 'old' : 'failed_always', params)
  if (!last.ok) return check('backup', 'warn', 'failed', params)
  return check('backup', 'ok', 'done', params)
}

export function restoreTestCheck(runs: Runs = NONE, now: Date): HealthCheck {
  const { last } = runs
  if (!last) return check('restore_test', 'warn', 'never')
  const params = { when: last.at }
  if (!last.ok) return check('restore_test', 'bad', 'failed', params)
  if (age(last.at, now) > RESTORE_TEST_STALE_MS) return check('restore_test', 'warn', 'old', params)
  return check('restore_test', 'ok', 'passed', params)
}

/** The monthly drill: the backup put back beside the running database and every total compared. */
export function drillCheck(runs: Runs = NONE, now: Date): HealthCheck {
  const { last, lastOkAt } = runs
  if (!last) return check('drill', 'warn', 'never')
  if (!last.ok) return check('drill', 'bad', 'failed', { when: last.at })
  const params = { when: last.at }
  if (age(lastOkAt, now) > DRILL_STALE_MS) return check('drill', 'warn', 'old', params)
  return check('drill', 'ok', 'passed', params)
}

/** A copy away from the machine. With a cloud, the records are away already and the copy is an extra. */
export function copyCheck(runs: Runs = NONE, now: Date, withCloud: boolean): HealthCheck {
  const { last, lastOkAt } = runs
  if (!last)
    return withCloud ? check('copy', 'off', 'cloud_has_records') : check('copy', 'warn', 'not_set_up')
  const params: HealthCheck['params'] = lastOkAt ? { when: lastOkAt } : {}
  if (!last.ok) return check('copy', 'bad', 'failed', params)
  if (age(lastOkAt, now) > COPY_STALE_MS) return check('copy', 'warn', 'old', params)
  return check('copy', 'ok', 'done', params)
}

/** The tools note a new version that waits, one that was put in, and one that had to be taken back. */
export function updateCheck(runs: Runs = NONE): HealthCheck {
  const { last } = runs
  if (!last) return check('update', 'ok', 'none')
  const [code, version = ''] = last.detail.split(':')
  if (code === 'not_fetched') return check('update', 'warn', 'not_fetched', { when: last.at })
  if (!last.ok) return check('update', 'bad', 'taken_back', { version, when: last.at })
  if (code === 'waiting') return check('update', 'warn', 'waiting', { version })
  return check('update', 'ok', 'installed', { version, when: last.at })
}

/** The certificate that lets phones use the camera. The detail of a successful run is the date it ends. */
export function certificateCheck(runs: Runs = NONE, now: Date): HealthCheck {
  const { last, lastOkAt } = runs
  if (!last) return check('certificate', 'off', 'not_set_up')
  if (!lastOkAt) return check('certificate', 'bad', 'failed', { reason: last.detail })
  // The date it ends, and for a name from the cloud that name, which is what people type on a phone.
  const [ends = '', name = ''] = last.ok ? last.detail.split(' ') : []
  const left = ends ? Math.floor((Date.parse(ends) - now.getTime()) / DAY) : null
  if (left !== null) {
    if (left < 0) return check('certificate', 'bad', 'ended')
    if (left < 14) return check('certificate', 'warn', 'ending', { count: left })
    return name
      ? check('certificate', 'ok', 'valid_at', { count: left, name })
      : check('certificate', 'ok', 'valid', { count: left })
  }
  // The last try to renew failed. There is time while the old one lasts.
  return check('certificate', 'warn', 'renewal_failed', { reason: last.detail })
}

export function diskCheck(freeBytes: number, totalBytes: number): HealthCheck {
  const gb = Math.floor(freeBytes / GB)
  const share = totalBytes > 0 ? freeBytes / totalBytes : 0
  if (freeBytes < 2 * GB || share < 0.03) return check('disk', 'bad', 'full', { gb })
  if (freeBytes < 10 * GB || share < 0.1) return check('disk', 'warn', 'low', { gb })
  return check('disk', 'ok', 'free', { gb })
}

/**
 * skewMs: how far this computer's clock is ahead of the cloud's, when there is a cloud. newestRecordAt: the latest
 * moment written down here. A record from the future means the clock went back.
 */
export function clockCheck(skewMs: number | null, newestRecordAt: string | null, now: Date): HealthCheck {
  const behindRecords = newestRecordAt ? Date.parse(newestRecordAt) - now.getTime() : 0
  const off = skewMs ?? (behindRecords > 0 ? -behindRecords : 0)
  const minutes = Math.round(Math.abs(off) / 60_000)
  if (minutes < 2) return check('clock', 'ok', 'right')
  return check('clock', minutes >= 10 ? 'bad' : 'warn', off > 0 ? 'ahead' : 'behind', { count: minutes })
}

export function databaseCheck(answerMs: number, sizeBytes: number): HealthCheck {
  const mb = Math.max(1, Math.round(sizeBytes / 1024 ** 2))
  return answerMs > 1_000
    ? check('database', 'warn', 'slow', { mb })
    : check('database', 'ok', 'working', { mb })
}

export interface CloudState {
  state: 'unlinked' | 'copying' | 'live' | 'releasing' | 'replaced'
  online: boolean
  unsent: number
  lastSeenAt: string | null
}

export function cloudCheck(link: CloudState, now: Date): HealthCheck {
  if (link.state === 'unlinked') return check('cloud', 'off', 'alone')
  if (link.state === 'replaced') return check('cloud', 'warn', 'replaced')
  if (link.state === 'copying') return check('cloud', 'warn', 'copying')
  if (link.online) return check('cloud', 'ok', 'connected')
  const level = age(link.lastSeenAt, now) > VENUE_AWAY_BAD_MS ? 'bad' : 'warn'
  return check('cloud', level, 'away', { count: link.unsent })
}

/**
 * The database is not encrypted by the product: the disk under it has to be, by BitLocker on Windows or by volume
 * encryption at a host. Only what was found or declared is claimed.
 */
export function diskEncryptionCheck(encrypted: boolean | null): HealthCheck {
  if (encrypted) return check('disk_encryption', 'ok', 'on')
  return check('disk_encryption', 'warn', encrypted === false ? 'off' : 'unknown')
}
