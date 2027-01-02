/**
 * The commands of a server in a venue. The installer and the owner's shortcuts call these.
 *
 *   node deploy/box/cli.ts setup   --home <folder> --release <folder> [--cloud <address>] [--address <address>]
 *                                  [--https-name <name> --https-provider duckdns|cloudflare --https-token <token>]
 *                                  [--copy-dir <folder>] [--restore-from <copy folder> --key <recovery key>]
 *   node deploy/box/cli.ts run     --home <folder>
 *   node deploy/box/cli.ts backup  --home <folder>
 *   node deploy/box/cli.ts restore --home <folder> <backup name>
 *   node deploy/box/cli.ts status  --home <folder>
 */
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { command, migrate } from './app.ts'
import { backupsIn, fetchCopy, nightly, restore } from './backup.ts'
import { createCluster, startCluster, stopCluster } from './database.ts'
import { localAddress } from './dns.ts'
import { defaults, folders, loadSettings, type Settings, saveSettings } from './settings.ts'
import { readStatus } from './status.ts'
import { startSupervisor } from './supervisor.ts'
import { currentRelease, setCurrent, stage, waitingRelease } from './update.ts'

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
  restoreFrom?: string
  key?: string
  /** For tests and special cases: changes any setting of a new installation. */
  overrides?: Partial<Settings>
}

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
  if (existsSync(folders(home).settings)) {
    const settings = loadSettings(home)
    // The owner may add these later by running the installer again.
    if (options.copyDir !== undefined) settings.copyDir = options.copyDir
    if (options.httpsName) {
      settings.httpsName = options.httpsName
      settings.httpsProvider = options.httpsProvider ?? settings.httpsProvider
      settings.httpsToken = options.httpsToken ?? settings.httpsToken
      settings.publicUrl = addressFor(settings, options.address)
    }
    saveSettings(settings)
    stage(settings, release)
    return { settings, staged: waitingRelease(settings) !== '' }
  }
  if (options.restoreFrom && !/^[0-9a-f]{64}$/i.test(options.key ?? '')) {
    throw new Error('Type the recovery key of the old computer, 64 letters and numbers')
  }
  const settings: Settings = {
    ...defaults(home),
    ...options.overrides,
    cloudUrl: options.cloud?.replace(/\/$/, '') ?? '',
    copyDir: options.copyDir ?? '',
    httpsName: options.httpsName ?? '',
    httpsProvider: options.httpsProvider ?? '',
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
    },
  })
  const [verb, argument] = positionals
  const home = values.home ?? process.env.MF_HOME
  if (!home) throw new Error('Name the folder of the installation with --home')
  const given = <K extends string>(name: K, value: string | undefined) =>
    (value ? { [name]: value } : {}) as Partial<Record<K, string>>

  if (verb === 'setup') {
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
    })
    say(
      staged
        ? 'The new version is put in tonight, when no till has an open shift.'
        : `Open ${settings.publicUrl}`,
    )
    say(`Recovery key, write it down and keep it away from this computer:\n${settings.secretKey}`)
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
    await nightly(settings)
    say(`Saved ${backupsIn(folders(settings.home).backups).at(-1)}`)
  } else if (verb === 'restore') {
    if (!argument) throw new Error(`Name a backup: ${backupsIn(folders(settings.home).backups).join(', ')}`)
    await putBack(settings, currentRelease(settings), argument)
    say('The backup is back. Invoices go on with a new prefix.')
  } else if (verb === 'status') {
    say(`Version: ${currentRelease(settings)}`)
    if (waitingRelease(settings)) say(`Waiting: ${waitingRelease(settings)}`)
    for (const line of readStatus(folders(settings.home).status).slice(-10)) {
      say(`${line.at}  ${line.kind}  ${line.ok ? 'ok' : 'FAILED'}  ${line.detail}`)
    }
  } else {
    throw new Error('Use: setup, run, backup, restore or status')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    process.stderr.write(`${(error as Error).message}\n`)
    process.exitCode = 1
  })
}
