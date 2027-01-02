import { describe, expect, it } from 'vitest'
import {
  backupCheck,
  certificateCheck,
  clockCheck,
  cloudCheck,
  copyCheck,
  diskCheck,
  type Runs,
  restoreTestCheck,
  updateCheck,
} from './checks.ts'

const now = new Date('2027-01-10T08:00:00Z')
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString()
const ran = (ok: boolean, hours: number, detail = '', okHours: number | null = ok ? hours : null): Runs => ({
  last: { ok, at: hoursAgo(hours), detail, sizeBytes: null },
  lastOkAt: okHours === null ? null : hoursAgo(okHours),
})

describe('backup', () => {
  it('is late after a day, with an hour of grace for the nightly job', () => {
    expect(backupCheck(ran(true, 24), now).level).toBe('ok')
    expect(backupCheck(ran(true, 26), now)).toMatchObject({ level: 'bad', code: 'old' })
  })
  it('warns when the latest failed but yesterday has one, and is bad when none is left', () => {
    expect(backupCheck(ran(false, 1, '', 5), now)).toMatchObject({ level: 'warn', code: 'failed' })
    expect(backupCheck(ran(false, 1, '', 40), now)).toMatchObject({ level: 'bad', code: 'old' })
    expect(backupCheck(ran(false, 1), now)).toMatchObject({ level: 'bad', code: 'failed_always' })
    expect(backupCheck(undefined, now)).toMatchObject({ level: 'bad', code: 'never' })
  })
  it('says when a restore test failed', () => {
    expect(restoreTestCheck(ran(false, 1), now).level).toBe('bad')
    expect(restoreTestCheck(ran(true, 100), now)).toMatchObject({ level: 'warn', code: 'old' })
  })
  it('asks for a copy away from the machine only where no cloud holds the records', () => {
    expect(copyCheck(undefined, now, false)).toMatchObject({ level: 'warn', code: 'not_set_up' })
    expect(copyCheck(undefined, now, true).level).toBe('off')
    expect(copyCheck(ran(false, 1), now, true).level).toBe('bad')
  })
})

describe('the machine', () => {
  const GB = 1024 ** 3
  it('warns before the disk is full', () => {
    expect(diskCheck(100 * GB, 200 * GB).level).toBe('ok')
    expect(diskCheck(8 * GB, 200 * GB).level).toBe('warn')
    expect(diskCheck(1 * GB, 200 * GB).level).toBe('bad')
  })
  it('knows a wrong clock from the cloud, or from records of the future', () => {
    expect(clockCheck(60_000, null, now).level).toBe('ok')
    expect(clockCheck(5 * 60_000, null, now)).toMatchObject({ level: 'warn', code: 'ahead' })
    expect(clockCheck(-30 * 60_000, null, now)).toMatchObject({ level: 'bad', code: 'behind' })
    expect(clockCheck(null, new Date(now.getTime() + 3_600_000).toISOString(), now).code).toBe('behind')
    // Records of yesterday are as they should be.
    expect(clockCheck(null, hoursAgo(20), now).level).toBe('ok')
  })
  it('grows more serious the longer the cloud is away', () => {
    const away = (hours: number) =>
      cloudCheck({ state: 'live', online: false, unsent: 3, lastSeenAt: hoursAgo(hours) }, now).level
    expect(away(1)).toBe('warn')
    expect(away(30)).toBe('bad')
  })
  it('counts the days of a certificate and notices a failed renewal', () => {
    const ends = (days: number) => new Date(now.getTime() + days * 86_400_000 + 1).toISOString()
    expect(certificateCheck(ran(true, 1, ends(60)), now).level).toBe('ok')
    expect(certificateCheck(ran(true, 1, `${ends(60)} v1.venues.example.com`), now)).toMatchObject({
      code: 'valid_at',
      params: { name: 'v1.venues.example.com' },
    })
    expect(certificateCheck(ran(true, 1, ends(5)), now)).toMatchObject({ level: 'warn', code: 'ending' })
    expect(certificateCheck(ran(true, 1, ends(-2)), now).code).toBe('ended')
    expect(certificateCheck(ran(false, 1, 'dns', 900), now).code).toBe('renewal_failed')
    expect(certificateCheck(ran(false, 1, 'dns'), now).code).toBe('failed')
  })
  it('tells a waiting version from one that was taken back', () => {
    expect(updateCheck(ran(true, 1, 'waiting:1.4.0'))).toMatchObject({
      level: 'warn',
      params: { version: '1.4.0' },
    })
    expect(updateCheck(ran(false, 1, 'taken_back:1.4.0'))).toMatchObject({
      level: 'bad',
      code: 'taken_back',
    })
  })
})
