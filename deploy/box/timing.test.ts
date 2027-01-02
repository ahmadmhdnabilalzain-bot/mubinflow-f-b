import { mkdirSync, rmSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { defaults, folders } from './settings.ts'
import { backupDue } from './supervisor.ts'
import { workFolder } from './test-support.ts'
import { inWindow, setCurrent, stage, type UpdateSteps, update, waitingRelease } from './update.ts'

const work = workFolder()
afterAll(() => work.remove())
const settings = defaults(work.path)
const local = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute)

describe('the night', () => {
  it('backs up at half past four, and at once after the computer was off then', () => {
    expect(backupDue(settings, local(1, 4, 31), local(1, 23))).toBe(false)
    expect(backupDue(settings, local(1, 4, 31), local(2, 4, 29))).toBe(false)
    expect(backupDue(settings, local(1, 4, 31), local(2, 4, 30))).toBe(true)
    // Made in the evening by hand: the night's one is still made.
    expect(backupDue(settings, local(1, 22), local(2, 4, 40))).toBe(true)
    expect(backupDue(settings, local(1, 4, 31), local(3, 12))).toBe(true)
    expect(backupDue(settings, null, local(1, 12))).toBe(true)
    // A failed try is not repeated every minute.
    expect(backupDue(settings, null, local(1, 12, 30), local(1, 12))).toBe(false)
    expect(backupDue(settings, null, local(1, 13, 1), local(1, 12))).toBe(true)
  })

  it('knows the window for a new version, also across midnight', () => {
    expect(inWindow(settings, local(1, 5))).toBe(true)
    expect(inWindow(settings, local(1, 7))).toBe(false)
    const late = { ...settings, updateFrom: '23:00', updateUntil: '02:00' }
    expect(inWindow(late, local(1, 23, 30))).toBe(true)
    expect(inWindow(late, local(2, 1))).toBe(true)
    expect(inWindow(late, local(2, 12))).toBe(false)
  })
})

describe('putting in a new version', () => {
  const happened: string[] = []
  const steps = (over: Partial<UpdateSteps> = {}): UpdateSteps => ({
    openShifts: async () => 0,
    backup: async () => {
      happened.push('backup')
      return 'b.dump'
    },
    stop: async () => void happened.push('stop'),
    migrate: async () => void happened.push('migrate'),
    start: async (release) => {
      happened.push(`start ${release}`)
      return true
    },
    restore: async (name) => void happened.push(`restore ${name}`),
    ...over,
  })
  const prepare = () => {
    happened.length = 0
    mkdirSync(folders(work.path).status, { recursive: true })
    rmSync(folders(work.path).next, { force: true })
    setCurrent(settings, 'v1')
    stage(settings, 'v2')
  }

  it('never stops the old one while a shift is open, not even when asked to go now', async () => {
    prepare()
    expect(await update(settings, steps({ openShifts: async () => 1 }), { now: true })).toBe('waiting')
    expect(happened).toEqual([])
    expect(waitingRelease(settings)).toBe('v2')
  })

  it('does nothing without a good backup', async () => {
    prepare()
    const failing = steps({ backup: async () => Promise.reject(new Error('disk full')) })
    await expect(update(settings, failing, { now: true })).rejects.toThrow('disk full')
    expect(happened).toEqual([])
  })

  it('restores the database and the old version when the new one fails to prepare it', async () => {
    prepare()
    const outcome = await update(settings, steps({ migrate: async () => Promise.reject(new Error('no')) }), {
      now: true,
    })
    expect(outcome).toBe('taken_back')
    expect(happened).toEqual(['backup', 'stop', 'stop', 'restore b.dump', 'start v1'])
  })
})
