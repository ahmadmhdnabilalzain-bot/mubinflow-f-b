/**
 * What one installation on a computer in a venue consists of. Everything that changes lies in one folder, the home; the
 * program lies elsewhere, one folder for each version, so the version before stays there to go back to.
 *
 * Only Node's own modules are used here: these tools must run before anything else works.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export interface Settings {
  home: string
  nodeKind: 'venue' | 'cloud'
  /** What devices type, for example "http://192.168.1.10". */
  publicUrl: string
  cloudUrl: string
  /** Encrypts stored secrets, and the copy away from the machine. Without it a backup cannot be fully read. */
  secretKey: string
  appPassword: string
  adminPassword: string
  /** The database server. Managed: these tools create it and start it. */
  databaseHost: string
  databasePort: number
  databaseName: string
  databaseAdmin: string
  managedDatabase: boolean
  /** Folder of pg_dump and the other PostgreSQL programs. Empty: found on the PATH. */
  pgBin: string
  /** The port the app listens on, reached only by this computer. */
  appPort: number
  /** The ports devices use. */
  httpPort: number
  httpsPort: number
  /** Where a copy of each backup goes, such as a USB drive. Empty: none. */
  copyDir: string
  /** Time of the nightly backup, and of the window for a new version, on this computer's clock. */
  backupAt: string
  updateFrom: string
  updateUntil: string
  keepDays: number
  /** Where new versions are fetched from by itself, and the key they must be signed with. Empty: off. */
  updateUrl: string
  updateKey: string
  /** The name phones use with https, and how to prove it is ours. Empty: plain http only. */
  httpsName: string
  httpsProvider: '' | 'duckdns' | 'cloudflare'
  httpsToken: string
}

const NAMES: Record<keyof Omit<Settings, 'home'>, string> = {
  nodeKind: 'MF_NODE_KIND',
  publicUrl: 'MF_PUBLIC_URL',
  cloudUrl: 'MF_CLOUD_URL',
  secretKey: 'MF_SECRET_KEY',
  appPassword: 'MF_APP_PASSWORD',
  adminPassword: 'MF_ADMIN_PASSWORD',
  databaseHost: 'MF_DB_HOST',
  databasePort: 'MF_DB_PORT',
  databaseName: 'MF_DB_NAME',
  databaseAdmin: 'MF_DB_ADMIN',
  managedDatabase: 'MF_DB_MANAGED',
  pgBin: 'MF_PG_BIN',
  appPort: 'MF_APP_PORT',
  httpPort: 'MF_HTTP_PORT',
  httpsPort: 'MF_HTTPS_PORT',
  copyDir: 'MF_COPY_DIR',
  backupAt: 'MF_BACKUP_AT',
  updateFrom: 'MF_UPDATE_FROM',
  updateUntil: 'MF_UPDATE_UNTIL',
  keepDays: 'MF_BACKUP_KEEP_DAYS',
  updateUrl: 'MF_UPDATE_URL',
  updateKey: 'MF_UPDATE_KEY',
  httpsName: 'MF_HTTPS_NAME',
  httpsProvider: 'MF_HTTPS_PROVIDER',
  httpsToken: 'MF_HTTPS_TOKEN',
}

export const secret = (bytes: number) => randomBytes(bytes).toString('hex')

export function defaults(home: string): Settings {
  return {
    home,
    nodeKind: 'venue',
    publicUrl: 'http://localhost',
    cloudUrl: '',
    secretKey: secret(32),
    appPassword: secret(24),
    adminPassword: secret(24),
    databaseHost: '127.0.0.1',
    // Not PostgreSQL's usual port, so a database that is on the computer already is left alone.
    databasePort: 5433,
    databaseName: 'mubinflow',
    databaseAdmin: 'mubinflow',
    managedDatabase: true,
    pgBin: '',
    appPort: 4000,
    httpPort: 80,
    httpsPort: 443,
    copyDir: '',
    // Bars sell until three. Backups and new versions wait until everybody has gone.
    backupAt: '04:30',
    updateFrom: '05:00',
    updateUntil: '07:00',
    keepDays: 14,
    updateUrl: '',
    updateKey: '',
    httpsName: '',
    httpsProvider: '',
    httpsToken: '',
  }
}

export const folders = (home: string) => ({
  settings: path.join(home, 'settings.env'),
  database: path.join(home, 'database'),
  data: path.join(home, 'data'),
  backups: path.join(home, 'backups'),
  status: path.join(home, 'status'),
  logs: path.join(home, 'logs'),
  certificates: path.join(home, 'certificates'),
  /** The server's own bridge to the printers keeps its connection and journal here. */
  bridge: path.join(home, 'bridge'),
  /** Versions fetched by itself. Those an installer brings lie beside the program. */
  versions: path.join(home, 'versions'),
  /** Names the version that runs, the one before it, and one that waits to be put in. */
  previous: path.join(home, 'previous-version'),
  current: path.join(home, 'current-version'),
  next: path.join(home, 'next-version'),
})

/** Recognises the key that belongs to a backup, without giving it away. The same as deploy/install.sh writes. */
export const keyMark = (secretKey: string) =>
  createHash('sha256').update(secretKey).digest('hex').slice(0, 12)

export function saveSettings(settings: Settings): void {
  const file = folders(settings.home).settings
  mkdirSync(settings.home, { recursive: true })
  const lines = Object.entries(NAMES).map(
    ([key, name]) => `${name}=${String(settings[key as keyof Settings])}`,
  )
  const text = [
    '# MubinFlow F&B. Keep a copy of MF_SECRET_KEY somewhere safe and away from this computer: without it,',
    '# allergies, bank details and two-step sign-in in a backup cannot be read by anyone.',
    ...lines,
    '',
  ].join('\n')
  writeFileSync(`${file}.new`, text, { mode: 0o600 })
  renameSync(`${file}.new`, file)
}

export function loadSettings(home: string): Settings {
  const text = readFileSync(folders(home).settings, 'utf8')
  const written = new Map(
    text
      .split(/\r?\n/)
      .filter((line) => line.includes('=') && !line.startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
  )
  const settings = defaults(home)
  const target = settings as unknown as Record<string, unknown>
  for (const [key, name] of Object.entries(NAMES)) {
    const value = written.get(name)
    if (value === undefined) continue
    const kind = typeof target[key]
    target[key] = kind === 'number' ? Number(value) : kind === 'boolean' ? value === 'true' : value
  }
  return settings
}

export const databaseUrl = (s: Settings, user: string, password: string, name = s.databaseName) =>
  `postgres://${user}:${encodeURIComponent(password)}@${s.databaseHost}:${s.databasePort}/${name}`

/** The settings the app itself reads. Only the step that changes the database learns its owner's password. */
export function appEnvironment(
  s: Settings,
  release: string,
  options: { owner?: boolean } = {},
): Record<string, string> {
  const { data, status } = folders(s.home)
  return {
    NODE_ENV: 'production',
    MF_NODE_KIND: s.nodeKind,
    MF_PUBLIC_URL: s.publicUrl,
    MF_CLOUD_URL: s.cloudUrl,
    MF_SECRET_KEY: s.secretKey,
    MF_DATABASE_URL: databaseUrl(s, 'mubinflow_app', s.appPassword),
    MF_ADMIN_DATABASE_URL: options.owner ? databaseUrl(s, s.databaseAdmin, s.adminPassword) : '',
    MF_DATA_DIR: data,
    MF_STATUS_DIR: status,
    MF_CERT_DIR: folders(s.home).certificates,
    MF_WEB_DIR: path.join(release, 'apps', 'web', 'dist'),
    // Reached only by the front door on this computer, which says where a request came from.
    MF_HOST: '127.0.0.1',
    MF_PORT: String(s.appPort),
    MF_PROXIES: '1',
    MF_VERSION: path.basename(release),
  }
}
