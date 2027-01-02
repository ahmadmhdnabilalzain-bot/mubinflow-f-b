/**
 * Puts a new version in, outside service hours and with a way back. The old version stays on the disk until the new one
 * answers; if it does not, the database is put back as it was and the old version runs again.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { folders, type Settings } from './settings.ts'
import { writeStatus } from './status.ts'

/** What updating needs from the rest of the machine. */
export interface UpdateSteps {
  openShifts(release: string): Promise<number>
  backup(): Promise<string>
  stop(): Promise<void>
  migrate(release: string): Promise<unknown>
  /** Starts this release and says whether it answers. */
  start(release: string): Promise<boolean>
  /** Puts the database back as it was before the update. */
  restore(backup: string): Promise<void>
}

export type Outcome = 'nothing' | 'waiting' | 'installed' | 'taken_back'

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')
const write = (file: string, text: string) => {
  writeFileSync(`${file}.new`, text)
  renameSync(`${file}.new`, file)
}

export const currentRelease = (s: Settings) => read(folders(s.home).current)
export const waitingRelease = (s: Settings) => read(folders(s.home).next)

/** Notes that a version waits to be put in. The app shows it to the owner. */
export function stage(s: Settings, release: string): void {
  if (release === currentRelease(s)) return
  write(folders(s.home).next, release)
  writeStatus(folders(s.home).status, 'update', true, `waiting:${versionOf(release)}`)
}

export const versionOf = (release: string) => release.split(/[\\/]/).filter(Boolean).at(-1) ?? release

export const setCurrent = (s: Settings, release: string) => write(folders(s.home).current, release)

/** True between the two clock times of this computer, also across midnight. */
export function inWindow(s: Settings, at: Date): boolean {
  const now = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  return s.updateFrom <= s.updateUntil
    ? now >= s.updateFrom && now < s.updateUntil
    : now >= s.updateFrom || now < s.updateUntil
}

export async function update(
  s: Settings,
  steps: UpdateSteps,
  options: { at?: Date; now?: boolean } = {},
): Promise<Outcome> {
  const { next, status } = folders(s.home)
  const wanted = waitingRelease(s)
  const old = currentRelease(s)
  if (!wanted || wanted === old) return 'nothing'
  // "Now" skips the clock, never the open shifts.
  if (!options.now && !inWindow(s, options.at ?? new Date())) return 'waiting'
  if ((await steps.openShifts(old)) > 0) return 'waiting'

  const backup = await steps.backup()
  await steps.stop()
  let works = false
  try {
    await steps.migrate(wanted)
    works = await steps.start(wanted)
  } catch {
    works = false
  }
  rmSync(next, { force: true })
  if (works) {
    write(folders(s.home).previous, old)
    setCurrent(s, wanted)
    writeStatus(status, 'update', true, `installed:${versionOf(wanted)}`)
    return 'installed'
  }
  await steps.stop()
  // Nothing was sold since the backup, so going back to it loses nothing. Should putting it back fail, the version
  // before is still started: a venue that sells on a newer database is better than one that cannot sell.
  await steps.restore(backup).catch((error: Error) => {
    writeStatus(status, 'update', false, `not_put_back:${error.message}`)
  })
  if (!(await steps.start(old))) throw new Error('The version before does not start either. See logs/app.log')
  writeStatus(status, 'update', false, `taken_back:${versionOf(wanted)}`)
  return 'taken_back'
}
