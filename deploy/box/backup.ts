/** The nightly backup, the test that it can be put back, the copy away from the machine, and putting one back. */
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { decryptFile, encryptFile, isEncrypted } from './copy.ts'
import { dropDatabase, dump, query, replaceDatabase, restoreInto } from './database.ts'
import { folders, keyMark, type Settings } from './settings.ts'
import { writeStatus } from './status.ts'

const DUMP = /^mubinflow-(\d{4}-\d{2}-\d{2}-\d{6})-[0-9a-f]{12}\.dump$/
const DAY = 86_400_000

/** Newest last. */
export const backupsIn = (directory: string): string[] =>
  existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => DUMP.test(name))
        .sort()
    : []

const stamp = (at: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`
}

/** Files never change once stored. Names with a dot are smaller copies of pictures, or files still being written. */
function filesUnder(directory: string, prefix = ''): string[] {
  const here = path.join(directory, prefix)
  if (!existsSync(here)) return []
  return readdirSync(here, { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(prefix, entry.name)
    if (entry.isDirectory()) return filesUnder(directory, name)
    return entry.name.includes('.') ? [] : [name]
  })
}

/** Every stored file of a backup folder: encrypted ones end in ".enc", those of an earlier version have no ending. */
const keptFiles = (directory: string): string[] => {
  const here = (prefix: string): string[] =>
    existsSync(path.join(directory, prefix))
      ? readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
          const name = path.join(prefix, entry.name)
          if (entry.isDirectory()) return here(name)
          return name.endsWith('.partial') ? [] : [name]
        })
      : []
  return here('')
}

async function keepNew(from: string, to: string, secretKey: string): Promise<void> {
  for (const name of filesUnder(from)) {
    const target = path.join(to, `${name}.enc`)
    if (!existsSync(target)) {
      mkdirSync(path.dirname(target), { recursive: true })
      await encryptFile(path.join(from, name), target, secretKey)
    }
    // Left open by an earlier version.
    rmSync(path.join(to, name), { force: true })
  }
}

/** Puts stored files back where they are missing. */
async function putBack(from: string, to: string, secretKey: string): Promise<void> {
  for (const kept of keptFiles(from)) {
    const target = path.join(to, kept.replace(/\.enc$/, ''))
    if (existsSync(target)) continue
    mkdirSync(path.dirname(target), { recursive: true })
    if (kept.endsWith('.enc')) await decryptFile(path.join(from, kept), target, secretKey)
    else copyFileSync(path.join(from, kept), target)
  }
}

function prune(directory: string, names: string[], keepDays: number): void {
  // The newest is kept whatever its age: after a long time switched off it is all there is.
  for (const name of names.slice(0, -1)) {
    const file = path.join(directory, name)
    if (Date.now() - statSync(file).mtimeMs > keepDays * DAY) rmSync(file, { force: true })
  }
}

/** Saves the database first and the files after it, so every file a record speaks of is there. */
export async function backupNow(s: Settings, at = new Date()): Promise<string> {
  const { backups, data, status } = folders(s.home)
  const name = `mubinflow-${stamp(at)}-${keyMark(s.secretKey)}.dump`
  const file = path.join(backups, name)
  try {
    mkdirSync(backups, { recursive: true })
    // Encrypted where it is made, so a backup folder on another disk gives nothing away.
    await dump(s, `${file}.open`)
    await encryptFile(`${file}.open`, `${file}.sealed`, s.secretKey)
    await keepNew(path.join(data, 'files'), path.join(backups, 'files'), s.secretKey)
    renameSync(`${file}.sealed`, file)
    rmSync(`${file}.open`, { force: true })
  } catch (error) {
    rmSync(`${file}.open`, { force: true })
    rmSync(`${file}.sealed`, { force: true })
    writeStatus(status, 'backup', false, (error as Error).message)
    throw error
  }
  prune(backups, backupsIn(backups), s.keepDays)
  writeStatus(status, 'backup', true, name, statSync(file).size)
  return name
}

/** Puts the backup into a second database, looks that the records are there, and removes it again. */
export async function testRestore(s: Settings, name: string): Promise<boolean> {
  const { backups, status } = folders(s.home)
  const other = `${s.databaseName}_restore_test`
  try {
    await restoreInto(s, path.join(backups, name), other)
    // The list of database steps and of companies must be readable. An empty one is right only on a new server.
    const counts = await query(
      s,
      'select (select count(*) from public.migration), (select count(*) from identity.company)',
      other,
    )
    const [steps = 0] = counts.split('|').map(Number)
    if (!steps) throw new Error('The restored database is empty')
    writeStatus(status, 'restore_test', true, name)
    return true
  } catch (error) {
    writeStatus(status, 'restore_test', false, (error as Error).message)
    return false
  } finally {
    await dropDatabase(s, other).catch(() => undefined)
  }
}

/** Writes the backup and the files to the copy folder, encrypted. Each file is written once. */
export async function copyAway(s: Settings, name: string): Promise<boolean> {
  const { backups, status } = folders(s.home)
  if (!s.copyDir) return false
  try {
    // A USB drive that is unplugged must not silently become a folder on this disk.
    if (!existsSync(s.copyDir)) throw new Error('The copy folder is not there')
    const target = path.join(s.copyDir, 'mubinflow-copy')
    mkdirSync(path.join(target, 'files'), { recursive: true })
    /** Already encrypted where it lies: copied as it is. One of an earlier version is encrypted on the way. */
    const send = async (from: string, to: string) => {
      mkdirSync(path.dirname(to), { recursive: true })
      if (!(await isEncrypted(from))) return encryptFile(from, to, s.secretKey)
      copyFileSync(from, `${to}.partial`)
      renameSync(`${to}.partial`, to)
    }
    await send(path.join(backups, name), path.join(target, `${name}.enc`))
    for (const file of keptFiles(path.join(backups, 'files'))) {
      const out = path.join(target, 'files', file.endsWith('.enc') ? file : `${file}.enc`)
      if (!existsSync(out)) await send(path.join(backups, 'files', file), out)
    }
    const old = readdirSync(target)
      .filter((f) => DUMP.test(f.replace(/\.enc$/, '')) && f.endsWith('.enc'))
      .sort()
    prune(target, old, s.keepDays)
    writeStatus(status, 'copy', true, name)
    return true
  } catch (error) {
    writeStatus(status, 'copy', false, (error as Error).message)
    return false
  }
}

/** The whole nightly round. A failed step is written down and the others still run. */
export async function nightly(s: Settings, at = new Date()): Promise<void> {
  const name = await backupNow(s, at)
  await testRestore(s, name)
  await copyAway(s, name)
}

/** True when this server works together with a cloud, which has every record. */
export const followsCloud = async (s: Settings, database = s.databaseName) =>
  (await query(
    s,
    "select count(*) from platform.sync_peer where kind = 'cloud' and revoked_at is null",
    database,
  )) !== '0'

/** Puts a backup back over the real database. The app must be stopped. */
export async function restore(s: Settings, name: string): Promise<void> {
  const { backups, data } = folders(s.home)
  const file = path.join(backups, path.basename(name))
  if (!existsSync(file)) throw new Error(`There is no ${name} in ${backups}`)
  if (!path.basename(name).endsWith(`-${keyMark(s.secretKey)}.dump`)) {
    throw new Error('This backup belongs to another installation. Its recovery key is needed.')
  }
  const look = `${s.databaseName}_restore_test`
  await restoreInto(s, file, look)
  const linked = await followsCloud(s, look).finally(() => dropDatabase(s, look))
  if (linked) {
    throw new Error(
      'This server works together with the cloud, which has everything. Install a new computer and connect it instead.',
    )
  }
  await replaceDatabase(s, file)
  await putBack(path.join(backups, 'files'), path.join(data, 'files'), s.secretKey)
}

/**
 * Brings the newest copy of another computer into this installation, which must have its recovery key. Returns the name
 * of the backup, ready for restore().
 */
export async function fetchCopy(s: Settings, copyDir: string): Promise<string> {
  const source = path.join(copyDir, 'mubinflow-copy')
  const newest = (existsSync(source) ? readdirSync(source) : [])
    .filter((f) => f.endsWith(`-${keyMark(s.secretKey)}.dump.enc`))
    .sort()
    .at(-1)
  if (!newest) throw new Error('No copy with this recovery key is in that folder')
  const { backups } = folders(s.home)
  const name = newest.replace(/\.enc$/, '')
  mkdirSync(path.join(backups, 'files'), { recursive: true })
  // They stay encrypted here too. restore() opens them with this installation's key, which must be the old one.
  copyFileSync(path.join(source, newest), path.join(backups, name))
  const files = path.join(source, 'files')
  for (const kept of keptFiles(files)) {
    const out = path.join(backups, 'files', kept)
    mkdirSync(path.dirname(out), { recursive: true })
    copyFileSync(path.join(files, kept), out)
  }
  return name
}
