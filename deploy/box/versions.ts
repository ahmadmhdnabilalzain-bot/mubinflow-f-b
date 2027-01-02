/**
 * Versions on the disk. The one running, the one before it (the way back) and one that waits are kept; older ones go.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { folders, type Settings } from './settings.ts'

const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')

/** Removes older versions from one folder of versions. Returns the names it removed. */
export function pruneVersions(s: Settings, directory: string): string[] {
  const { current, previous, next } = folders(s.home)
  const kept = [current, previous, next]
    .map(read)
    .filter(Boolean)
    .map((p) => path.resolve(p))
  // Nothing is removed before it is known what runs.
  if (kept.length === 0 || !existsSync(directory)) return []
  const removed: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const release = path.resolve(directory, entry.name)
    // Only folders that are a version of this program: each says which it is.
    if (!entry.isDirectory() || kept.includes(release) || !existsSync(path.join(release, 'VERSION'))) continue
    try {
      rmSync(release, { recursive: true, force: true })
      removed.push(entry.name)
    } catch {
      // A file still in use, or no right to remove it: the installer, run by an administrator, tries again.
    }
  }
  return removed
}
