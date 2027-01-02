/** PostgreSQL through its own programs: creating, starting, saving and putting back. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import path from 'node:path'
import { decryptFile, isEncrypted } from './copy.ts'
import { folders, type Settings } from './settings.ts'

export interface Ran {
  code: number
  out: string
  error: string
}

export function run(
  program: string,
  args: readonly string[],
  options: { env?: Record<string, string>; cwd?: string } = {},
): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      env: { ...process.env, ...options.env },
      cwd: options.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let out = ''
    let error = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.stderr.on('data', (chunk) => {
      error += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? 1, out, error }))
  })
}

export async function must(ran: Promise<Ran>, what: string): Promise<string> {
  const { code, out, error } = await ran
  if (code !== 0) throw new Error(`${what}: ${error.trim() || out.trim() || `ended with ${code}`}`)
  return out
}

export const pgProgram = (s: Settings, name: string) => (s.pgBin ? path.join(s.pgBin, name) : name)

const asOwner = (s: Settings, database: string) => ({
  PGHOST: s.databaseHost,
  PGPORT: String(s.databasePort),
  PGUSER: s.databaseAdmin,
  PGPASSWORD: s.adminPassword,
  PGDATABASE: database,
})

const pg = (s: Settings, program: string, args: readonly string[], database = s.databaseName) =>
  must(run(pgProgram(s, program), args, { env: asOwner(s, database) }), program)

export async function query(s: Settings, statement: string, database = s.databaseName): Promise<string> {
  return (await pg(s, 'psql', ['-qtA', '-v', 'ON_ERROR_STOP=1', '-c', statement], database)).trim()
}

/** Makes the database folder on first use. Only this computer can reach the database, and only with a password. */
export async function createCluster(s: Settings): Promise<void> {
  const { database } = folders(s.home)
  if (existsSync(path.join(database, 'PG_VERSION'))) return
  mkdirSync(database, { recursive: true, mode: 0o700 })
  const passwordFile = path.join(s.home, '.initial-password')
  writeFileSync(passwordFile, s.adminPassword, { mode: 0o600 })
  try {
    await must(
      run(pgProgram(s, 'initdb'), [
        '-D',
        database,
        '-U',
        s.databaseAdmin,
        '--pwfile',
        passwordFile,
        '--auth=scram-sha-256',
        '--encoding=UTF8',
        '--locale=C',
        // Lists sort the way people read, in Arabic too. The same as apps/api/src/platform/migrate.ts.
        '--locale-provider=icu',
        '--icu-locale=en-US',
      ]),
      'initdb',
    )
  } finally {
    rmSync(passwordFile, { force: true })
  }
}

export async function isRunning(s: Settings): Promise<boolean> {
  const { code } = await run(pgProgram(s, 'pg_isready'), ['-h', s.databaseHost, '-p', String(s.databasePort)])
  return code === 0
}

export async function startCluster(s: Settings): Promise<void> {
  if (await isRunning(s)) return
  const { database, logs } = folders(s.home)
  mkdirSync(logs, { recursive: true })
  // A socket folder this user may write in. Windows has no such sockets and ignores the setting.
  const sockets = process.platform === 'win32' ? '' : ` -k "${database}"`
  const options = `-p ${s.databasePort} -h ${s.databaseHost}${sockets}`
  await new Promise<void>((resolve, reject) => {
    // The database goes on running after this program: it must not hold on to our pipes.
    const child = spawn(
      pgProgram(s, 'pg_ctl'),
      ['start', '-w', '-t', '120', '-D', database, '-l', path.join(logs, 'database.log'), '-o', options],
      { stdio: 'ignore', windowsHide: true },
    )
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error('The database did not start. See logs/database.log')),
    )
  })
}

export async function stopCluster(s: Settings): Promise<void> {
  await must(run(pgProgram(s, 'pg_ctl'), ['stop', '-m', 'fast', '-D', folders(s.home).database]), 'pg_ctl')
}

export const databaseExists = async (s: Settings, name = s.databaseName) =>
  (await query(s, `select count(*) from pg_database where datname = '${name}'`, 'postgres')) === '1'

/** Saves the whole database into one file, and reads it back: a backup that cannot be read is none. */
export async function dump(s: Settings, file: string, snapshot?: string): Promise<void> {
  const from = snapshot ? [`--snapshot=${snapshot}`] : []
  await pg(s, 'pg_dump', ['--format=custom', ...from, `--file=${file}`])
  await pg(s, 'pg_restore', [`--file=${devNull}`, file])
}

/** What a database holds, one "name|figure" a line: totals.sql. */
const TOTALS = () => readFileSync(path.join(import.meta.dirname, 'totals.sql'), 'utf8')

export const totalsOf = async (s: Settings, database = s.databaseName): Promise<string> =>
  query(s, TOTALS(), database)

/** Saves the database, and returns its totals as they were at the very instant that was saved. */
export async function dumpWithTotals(s: Settings, file: string): Promise<string> {
  const psql = spawn(pgProgram(s, 'psql'), ['-qtA', '-v', 'ON_ERROR_STOP=1'], {
    env: { ...process.env, ...asOwner(s, s.databaseName) },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let out = ''
  let error = ''
  let heard = () => {}
  psql.stdout.on('data', (chunk) => {
    out += chunk
    heard()
  })
  psql.stderr.on('data', (chunk) => {
    error += chunk
  })
  const ended = new Promise<number>((resolve, reject) => {
    psql.on('error', reject)
    psql.on('close', (code) => resolve(code ?? 1))
  })
  const failed = () => new Error(`psql: ${error.trim() || 'ended early'}`)
  try {
    // One transaction stays open around the dump and the counting, so both see the same instant.
    psql.stdin.write('begin isolation level repeatable read read only;\nselect pg_export_snapshot();\n')
    await Promise.race([
      new Promise<void>((resolve) => {
        heard = () => {
          if (out.includes('\n')) resolve()
        }
      }),
      ended.then(() => {
        throw failed()
      }),
    ])
    const snapshot = out.split('\n')[0]?.trim() ?? ''
    out = ''
    await dump(s, file, snapshot)
    psql.stdin.end(`${TOTALS()}\ncommit;\n`)
    if ((await ended) !== 0) throw failed()
    return out.replaceAll('\r', '').trim()
  } finally {
    psql.kill()
  }
}

/** A database that sorts as the app's own does (apps/api/src/platform/migrate.ts), whatever the server was made with. */
const SORTING = `template template0 locale_provider icu icu_locale 'en-US'`

const drop = (s: Settings, name: string) =>
  query(s, `drop database if exists "${name}" with (force)`, 'postgres')

/** Puts a saved database into a new one beside the real one. */
export async function restoreInto(s: Settings, file: string, name: string): Promise<void> {
  await drop(s, name)
  await query(s, `create database "${name}" ${SORTING}`, 'postgres')
  const sealed = await isEncrypted(file)
  // pg_restore reads a file of its own. It is removed whatever happens.
  const open = sealed ? `${file}.plain` : file
  try {
    if (sealed) await decryptFile(file, open, s.secretKey)
    await pg(s, 'pg_restore', ['--exit-on-error', '--no-owner', `--dbname=${name}`, open], name)
  } finally {
    if (sealed) rmSync(open, { force: true })
  }
}

/** The real database goes only once the backup was read completely into another one. */
export async function replaceDatabase(s: Settings, file: string): Promise<void> {
  const other = `${s.databaseName}_restore`
  await restoreInto(s, file, other)
  await drop(s, s.databaseName)
  await query(s, `alter database "${other}" rename to "${s.databaseName}"`, 'postgres')
}

export const dropDatabase = drop
