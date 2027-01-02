/**
 * The commands of a server in a venue. The installer and the owner's shortcuts call these.
 *
 *   node deploy/box/cli.ts setup   --home <folder> --release <folder> [--cloud <address>] [--address <address>]
 *                                  [--https-name <name> --https-provider duckdns|cloudflare --https-token <token>]
 *                                  [--copy-dir <folder>] [--restore-from <copy folder> --key <recovery key>]
 *                                  [--answers <file.json>] [--result <file>]
 *                                  [--update-url <address> --update-key <public key>]
 *                                  [--pg-bin <folder>] [--http-port <n>] [--https-port <n>]
 *
 * The installer writes its answers, some of them secret, into a file rather than on the command line, where any program
 * could read them, and reads the address and the recovery key back from the result file.
 *   node deploy/box/cli.ts run     --home <folder>
 *   node deploy/box/cli.ts backup  --home <folder>
 *   node deploy/box/cli.ts restore --home <folder> <backup name>
 *   node deploy/box/cli.ts status  --home <folder>
 *   node deploy/box/cli.ts unlock  --home <folder> <email>    when nobody can sign in any more
 *   node deploy/box/cli.ts move-out --home <folder> <file>    to take a venue without a cloud into one
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { command, migrate } from './app.ts'
import { backupsIn, drill, fetchCopy, nightly, restore } from './backup.ts'
import { createCluster, isRunning, startCluster, stopCluster } from './database.ts'
import { localAddress } from './dns.ts'
import { choosePorts } from './ports.ts'
import { linkPackages } from './release.ts'
import { defaults, folders, loadSettings, type Settings, saveSettings } from './settings.ts'
import { readStatus } from './status.ts'
import { startSupervisor } from './supervisor.ts'
import { currentRelease, setCurrent, stage, waitingRelease } from './update.ts'
import { pruneVersions } from './versions.ts'

/** The launcher starts this program again when it ends with this code: a new version is in place. */
export const RESTART = 75

export interface SetupOptions {
  home: string
  release: string
  cloud?: string
  address?: string
  httpsName?: string
  httpsProvider?: Settings['httpsProvider']
  httpsToken?: string
  copyDir?: string
  /** Turns on fetching new versions by itself. Off unless both are given. */
  updateUrl?: string
  updateKey?: string
  restoreFrom?: string
  key?: string
  /** For tests and special cases: changes any setting of a new installation. */
  overrides?: Partial<Settings>
}

/** The service runs the database; a command used while it is stopped starts it for as long as it needs. */
export async function withDatabase<T>(s: Settings, work: () => Promise<T>): Promise<T> {
  if (!s.managedDatabase || (await isRunning(s))) return work()
  await startCluster(s)
  try {
    return await work()
  } finally {
    await stopCluster(s)
  }
}

/** A DuckDNS name says where it lives by itself. Any other name is looked after at Cloudflare. */
export const providerFor = (name: string): Settings['httpsProvider'] =>
  /\.duckdns\.org$/i.test(name) ? 'duckdns' : 'cloudflare'

/** Puts a backup back and makes the database fit for use: new columns, and a new series of invoice numbers. */
export async function putBack(s: Settings, release: string, name: string): Promise<void> {
  await restore(s, name)
  await migrate(s, release)
  await command(s, release, 'restored')
}

function addressFor(s: Settings, given: string | undefined): string {
  if (given) return given.replace(/\/$/, '')
  if (s.httpsName) return `https://${s.httpsName}${s.httpsPort === 443 ? '' : `:${s.httpsPort}`}`
  const ip = localAddress() ?? 'localhost'
  return `http://${ip}${s.httpPort === 80 ? '' : `:${s.httpPort}`}`
}

/** Installs, or, on a computer that has an installation, notes the new version to be put in outside service hours. */
export async function setup(options: SetupOptions): Promise<{ settings: Settings; staged: boolean }> {
  const home = path.resolve(options.home)
  const release = path.resolve(options.release)
  linkPackages(release)
  // Installed means that a version runs. A first installation that stopped halfway has settings, and passwords the
  // database was made with, but no version yet: it is simply done again.
  if (existsSync(folders(home).current)) {
    const settings = loadSettings(home)
    // The owner may add these later by running the installer again.
    if (options.copyDir !== undefined) settings.copyDir = options.copyDir
    if (options.httpsName) {
      settings.httpsName = options.httpsName
      settings.httpsProvider = options.httpsProvider ?? providerFor(options.httpsName)
      settings.httpsToken = options.httpsToken ?? settings.httpsToken
      settings.publicUrl = addressFor(settings, options.address)
    }
    if (options.updateUrl !== undefined) settings.updateUrl = options.updateUrl
    if (options.updateKey !== undefined) settings.updateKey = options.updateKey
    saveSettings(settings)
    stage(settings, release)
    // Run by the installer as an administrator, who may remove what the service may not.
    pruneVersions(settings, path.dirname(release))
    return { settings, staged: waitingRelease(settings) !== '' }
  }
  if (options.restoreFrom && !/^[0-9a-f]{64}$/i.test(options.key ?? '')) {
    throw new Error('Type the recovery key of the old computer, 64 letters and numbers')
  }
  const earlier = existsSync(folders(home).settings) ? loadSettings(home) : null
  const settings: Settings = {
    ...(earlier ?? { ...defaults(home), ...(await choosePorts(options.overrides ?? {})) }),
    ...options.overrides,
    cloudUrl: options.cloud?.replace(/\/$/, '') ?? '',
    copyDir: options.copyDir ?? '',
    updateUrl: options.updateUrl ?? '',
    updateKey: options.updateKey ?? '',
    httpsName: options.httpsName ?? '',
    httpsProvider: options.httpsName ? (options.httpsProvider ?? providerFor(options.httpsName)) : '',
    httpsToken: options.httpsToken ?? '',
    ...(options.key ? { secretKey: options.key.toLowerCase() } : {}),
  }
  settings.publicUrl = addressFor(settings, options.address)
  mkdirSync(home, { recursive: true })
  saveSettings(settings)
  if (settings.managedDatabase) {
    await createCluster(settings)
    await startCluster(settings)
  }
  try {
    await migrate(settings, release)
    setCurrent(settings, release)
    if (options.restoreFrom) {
      await putBack(settings, release, await fetchCopy(settings, options.restoreFrom))
    }
  } finally {
    if (settings.managedDatabase) await stopCluster(settings)
  }
  return { settings, staged: false }
}

const say = (text: string) => process.stdout.write(`${text}\n`)

/** Settings of a new installation that only special cases change. */
function chosen(values: Record<string, unknown>): Partial<Settings> {
  const text = (name: string) => (typeof values[name] === 'string' ? (values[name] as string) : '')
  const ports = {
    httpPort: 'http-port',
    httpsPort: 'https-port',
    databasePort: 'database-port',
    appPort: 'app-port',
  }
  return {
    ...Object.fromEntries(
      Object.entries(ports).flatMap(([setting, option]) =>
        text(option) ? [[setting, Number(text(option))]] : [],
      ),
    ),
    ...(text('pg-bin') ? { pgBin: text('pg-bin') } : {}),
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      home: { type: 'string' },
      release: { type: 'string' },
      cloud: { type: 'string' },
      address: { type: 'string' },
      'https-name': { type: 'string' },
      'https-provider': { type: 'string' },
      'https-token': { type: 'string' },
      'copy-dir': { type: 'string' },
      'restore-from': { type: 'string' },
      key: { type: 'string' },
      answers: { type: 'string' },
      result: { type: 'string' },
      'update-url': { type: 'string' },
      'update-key': { type: 'string' },
      'pg-bin': { type: 'string' },
      'http-port': { type: 'string' },
      'https-port': { type: 'string' },
      'database-port': { type: 'string' },
      'app-port': { type: 'string' },
    },
  })
  const [verb, argument] = positionals
  const home = values.home ?? process.env.MF_HOME
  if (!home) throw new Error('Name the folder of the installation with --home')
  const given = <K extends string>(name: K, value: string | undefined) =>
    (value ? { [name]: value } : {}) as Partial<Record<K, string>>

  if (verb === 'setup') {
    if (values.answers) {
      const answers = JSON.parse(readFileSync(values.answers, 'utf8').replace(/^\uFEFF/, '')) as Record<
        string,
        string
      >
      // An answer left empty in the installer is not given.
      for (const [name, value] of Object.entries(answers)) {
        if (value) (values as Record<string, string>)[name] = value
      }
    }
    const provider = values['https-provider'] as Settings['httpsProvider'] | undefined
    if (provider && provider !== 'duckdns' && provider !== 'cloudflare')
      throw new Error('Unknown name service')
    const { settings, staged } = await setup({
      home,
      release: values.release ?? path.resolve(import.meta.dirname, '../..'),
      ...given('cloud', values.cloud),
      ...given('address', values.address),
      ...given('httpsName', values['https-name']),
      ...(provider ? { httpsProvider: provider as NonNullable<Settings['httpsProvider']> } : {}),
      ...given('httpsToken', values['https-token']),
      ...given('copyDir', values['copy-dir']),
      ...given('restoreFrom', values['restore-from']),
      ...given('key', values.key),
      ...given('updateUrl', values['update-url']),
      ...given('updateKey', values['update-key']),
      overrides: chosen(values),
    })
    const done = [
      staged
        ? 'The new version is put in tonight, when no till has an open shift.'
        : `Open ${settings.publicUrl}`,
      'Recovery key. Write it down and keep it away from this computer:',
      settings.secretKey,
    ].join('\r\n')
    if (values.result) writeFileSync(values.result, done)
    else say(done)
    return
  }

  const settings = loadSettings(path.resolve(home))
  if (verb === 'run') {
    const supervisor = await startSupervisor(settings, {
      onUpdated: () => void supervisor.stop().then(() => process.exit(RESTART)),
    })
    const round = () =>
      supervisor.tick().catch((error) => process.stderr.write(`${(error as Error).stack}\n`))
    const timer = setInterval(round, 60_000)
    void round()
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        clearInterval(timer)
        void supervisor.stop().then(
          () => process.exit(0),
          () => process.exit(1),
        )
      })
    }
    return
  }
  if (verb === 'backup') {
    await withDatabase(settings, () => nightly(settings))
    say(`Saved ${backupsIn(folders(settings.home).backups).at(-1)}`)
  } else if (verb === 'drill') {
    const { passed, report } = await withDatabase(settings, () => drill(settings, argument))
    say(report)
    if (!passed) process.exitCode = 1
  } else if (verb === 'restore') {
    if (!argument) throw new Error(`Name a backup: ${backupsIn(folders(settings.home).backups).join(', ')}`)
    await withDatabase(settings, () => putBack(settings, currentRelease(settings), argument))
    say('The backup is back. Invoices go on with a new prefix.')
  } else if (verb === 'unlock') {
    if (!argument) throw new Error('Give the email address of the account')
    say(
      await withDatabase(settings, () =>
        command(settings, currentRelease(settings), 'recover', false, [argument]),
      ),
    )
  } else if (verb === 'move-out') {
    // For a venue that ran on its own and moves to the cloud: docs/INSTALL.md.
    if (!argument) throw new Error('Say where to write the file')
    const file = path.resolve(argument)
    say(
      await withDatabase(settings, () =>
        command(settings, currentRelease(settings), 'move-out', false, [file]),
      ),
    )
  } else if (verb === 'status') {
    say(`Version: ${currentRelease(settings)}`)
    if (waitingRelease(settings)) say(`Waiting: ${waitingRelease(settings)}`)
    for (const line of readStatus(folders(settings.home).status).slice(-10)) {
      say(`${line.at}  ${line.kind}  ${line.ok ? 'ok' : 'FAILED'}  ${line.detail}`)
    }
  } else {
    throw new Error('Use: setup, run, backup, drill, restore, unlock, move-out or status')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    process.stderr.write(`${(error as Error).message}\n`)
    process.exitCode = 1
  })
}
