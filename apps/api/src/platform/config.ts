import path from 'node:path'
import { z } from 'zod'

const AiModels = z.partialRecord(z.enum(['anthropic', 'gemini', 'openai', 'fal']), z.string())
const AiPrices = z.record(
  z.string(),
  z.object({ input: z.number().min(0), output: z.number().min(0), image: z.number().min(0).optional() }),
)

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MF_PORT: z.coerce.number().int().default(4000),
  MF_HOST: z.string().default('0.0.0.0'),
  /** cloud: serves many companies. venue: the server inside one venue. */
  MF_NODE_KIND: z.enum(['cloud', 'venue']).default('cloud'),
  /** Used by the running app: limited rights, tenant isolation applies. */
  MF_DATABASE_URL: z.string().default('postgres://mubinflow_app:mubinflow_app@localhost:5432/mubinflow_dev'),
  /** The owner of the database. Only the migrate step gets it: a server that runs for real never knows it. */
  MF_ADMIN_DATABASE_URL: z.string().optional(),
  MF_DATA_DIR: z.string().default(path.resolve(import.meta.dirname, '../../../../.data')),
  /** Encrypts stored secrets. 32 bytes in hex. */
  MF_SECRET_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  MF_PUBLIC_URL: z.url().default('http://localhost:5173'),
  /**
   * How many proxies stand in front of this server. Only they are believed about a visitor's address and https.
   * By default one when the public address is https, because this server itself speaks plain http, otherwise none.
   */
  MF_PROXIES: z.coerce.number().int().min(0).max(10).optional(),
  /** Venue servers: address of the cloud they sync with. */
  MF_CLOUD_URL: z.url().optional(),
  /** Set on an extra server process only: the address of the first one. See docs/PERFORMANCE.md. */
  MF_PRIMARY_URL: z.url().optional(),
  /** Whether the disk that holds the database is encrypted, as the installer found it or the host says. */
  MF_DISK_ENCRYPTED: z.enum(['yes', 'no']).optional(),
  /** The country the server and its database are in, as two letters. The server cannot see this from inside. */
  MF_DATA_REGION: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
  MF_WEB_DIR: z.string().optional(),
  /**
   * Cloud: a domain of yours under which venue servers get a name and a certificate, and a Cloudflare token that may
   * change its DNS. Without both, venues are offered no certificate.
   */
  MF_VENUE_DOMAIN: z
    .string()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)
    .optional(),
  MF_VENUE_DNS_TOKEN: z.string().optional(),
  MF_ACME_DIRECTORY: z.url().optional(),
  /** Venue: where the certificate from the cloud is put for the front door to use. */
  MF_CERT_DIR: z.string().optional(),
  /** Where the backup and update tools say what happened. Unset: this server is looked after by somebody else. */
  MF_STATUS_DIR: z.string().optional(),
  MF_LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
  /**
   * The seller's public key, which licences are checked with. Set in the product as it is delivered. Without it a venue
   * server keeps the first one it is told.
   */
  MF_LICENCE_PUBLIC_KEY: z.string().optional(),
  /** The seller's keys for language and image models, for companies that do not bring their own. */
  MF_AI_ANTHROPIC_KEY: z.string().optional(),
  MF_AI_GEMINI_KEY: z.string().optional(),
  MF_AI_OPENAI_KEY: z.string().optional(),
  MF_AI_FAL_KEY: z.string().optional(),
  /** The model each provider is asked for unless a company names another, as {"gemini":"model-name"}. */
  MF_AI_MODELS: z.string().optional(),
  /** The same for pictures, as {"gemini":"image-model-name"}. */
  MF_AI_IMAGE_MODELS: z.string().optional(),
  /** What each model costs in US dollars, as {"model-name":{"input":1,"output":5,"image":0.04}} per million tokens. */
  MF_AI_PRICES: z.string().optional(),
  /** The most one company may spend in a month on the seller's keys. */
  MF_AI_SELLER_LIMIT_FILS: z.coerce.number().int().min(0).optional(),
  /** For browser tests and demos: answers are made up here and nothing is sent. Ignored in production. */
  MF_AI_PRACTICE: z.enum(['0', '1']).default('0'),
  /** This installation holds demo venues only: they may be made from the console and rebuilt at night. */
  MF_DEMO: z.enum(['0', '1']).default('0'),
  /** A file that stands for every picture where practice is on. */
  MF_AI_PRACTICE_PICTURE: z.string().optional(),
  /**
   * The seller's keys for cards in Apple Wallet (a pass type certificate, its key and Apple's intermediate
   * certificate, as PEM) and Google Wallet (an issuer and its service account). Without them there are no wallet cards
   * on a live system.
   */
  MF_WALLET_APPLE_CERT: z.string().optional(),
  MF_WALLET_APPLE_KEY: z.string().optional(),
  MF_WALLET_APPLE_WWDR: z.string().optional(),
  MF_WALLET_APPLE_PASS_TYPE: z.string().optional(),
  MF_WALLET_APPLE_TEAM: z.string().optional(),
  MF_WALLET_GOOGLE_ISSUER: z.string().optional(),
  MF_WALLET_GOOGLE_EMAIL: z.string().optional(),
  MF_WALLET_GOOGLE_KEY: z.string().optional(),
  /** Password hashing cost. Lowered in tests only. */
  MF_SCRYPT_COST: z.coerce.number().int().default(32_768),
})

export interface Config {
  env: 'development' | 'test' | 'production'
  port: number
  host: string
  nodeKind: 'cloud' | 'venue'
  databaseUrl: string
  adminDatabaseUrl: string | null
  dataDir: string
  secretKey: Buffer
  publicUrl: string
  proxies: number
  cloudUrl: string | null
  /** null: this process is the only one, or the first of several. */
  primaryUrl: string | null
  webDir: string | null
  statusDir: string | null
  /** null: nobody knows. */
  diskEncrypted: boolean | null
  /** The country the data is kept in, as the operator says. Null: not said. */
  dataRegion: string | null
  venueDomain: string | null
  venueDnsToken: string | null
  acmeDirectory: string | null
  certDir: string | null
  logLevel: 'silent' | 'error' | 'warn' | 'info' | 'debug'
  scryptCost: number
  demoSite: boolean
  ai: {
    keys: Partial<Record<'anthropic' | 'gemini' | 'openai' | 'fal', string>>
    models: Partial<Record<'anthropic' | 'gemini' | 'openai' | 'fal', string>>
    imageModels: Partial<Record<'anthropic' | 'gemini' | 'openai' | 'fal', string>>
    prices: Record<string, { input: number; output: number; image?: number | undefined }>
    sellerLimitFils: number | null
    practice: boolean
    practicePicture: string | null
  }
  licencePublicKey: string | null
  wallet: {
    apple: { certificate: string; key: string; wwdr: string; passTypeId: string; teamId: string } | null
    google: { issuerId: string; serviceEmail: string; key: string } | null
  }
}

const DEVELOPMENT_KEY = '11'.repeat(32)
const DEVELOPMENT_ADMIN_URL = 'postgres://mubinflow:mubinflow@localhost:5432/mubinflow_dev'

/** A key pasted into one line of a settings file keeps its line breaks as \\n. */
const pem = (value: string) => value.replaceAll('\\n', '\n')

/** All of a wallet's keys, or none: half of them could only make cards that no phone takes. */
function walletKeys(env: z.infer<typeof Env>): Config['wallet'] {
  const apple = [
    env.MF_WALLET_APPLE_CERT,
    env.MF_WALLET_APPLE_KEY,
    env.MF_WALLET_APPLE_WWDR,
    env.MF_WALLET_APPLE_PASS_TYPE,
    env.MF_WALLET_APPLE_TEAM,
  ]
  const google = [env.MF_WALLET_GOOGLE_ISSUER, env.MF_WALLET_GOOGLE_EMAIL, env.MF_WALLET_GOOGLE_KEY]
  const [certificate, key, wwdr, passTypeId, teamId] = apple as string[]
  const [issuerId, serviceEmail, googleKey] = google as string[]
  return {
    apple: apple.every(Boolean)
      ? {
          certificate: pem(certificate as string),
          key: pem(key as string),
          wwdr: pem(wwdr as string),
          passTypeId: passTypeId as string,
          teamId: teamId as string,
        }
      : null,
    google: google.every(Boolean)
      ? { issuerId: issuerId as string, serviceEmail: serviceEmail as string, key: pem(googleKey as string) }
      : null,
  }
}

/** What is public in this repository must never protect a real restaurant. */
function refuseDevelopmentValues(source: Record<string, string | undefined>): void {
  const password = (url: string | undefined) => (url ? new URL(url).password : '')
  const unsafe = [
    (!source.MF_SECRET_KEY || source.MF_SECRET_KEY === DEVELOPMENT_KEY) && 'MF_SECRET_KEY',
    ['', 'mubinflow_app'].includes(password(source.MF_DATABASE_URL)) && 'MF_DATABASE_URL',
    source.MF_ADMIN_DATABASE_URL !== undefined &&
      ['', 'mubinflow'].includes(password(source.MF_ADMIN_DATABASE_URL)) &&
      'MF_ADMIN_DATABASE_URL',
    !source.MF_PUBLIC_URL && 'MF_PUBLIC_URL',
  ].filter((name) => name !== false)
  if (unsafe.length > 0) {
    throw new Error(`Set your own value for ${unsafe.join(', ')} before using this server for real`)
  }
}

export function loadConfig(given: Record<string, string | undefined> = process.env): Config {
  // A setting left empty is not set.
  const source = Object.fromEntries(Object.entries(given).filter(([, value]) => value))
  const env = Env.parse(source)
  if (env.NODE_ENV === 'production') refuseDevelopmentValues(source)
  return {
    env: env.NODE_ENV,
    port: env.MF_PORT,
    host: env.MF_HOST,
    nodeKind: env.MF_NODE_KIND,
    databaseUrl: env.MF_DATABASE_URL,
    adminDatabaseUrl:
      env.MF_ADMIN_DATABASE_URL ?? (env.NODE_ENV === 'production' ? null : DEVELOPMENT_ADMIN_URL),
    dataDir: env.MF_DATA_DIR,
    secretKey: Buffer.from(env.MF_SECRET_KEY ?? DEVELOPMENT_KEY, 'hex'),
    publicUrl: env.MF_PUBLIC_URL.replace(/\/$/, ''),
    proxies: env.MF_PROXIES ?? (env.MF_PUBLIC_URL.startsWith('https:') ? 1 : 0),
    cloudUrl: env.MF_CLOUD_URL?.replace(/\/$/, '') ?? null,
    primaryUrl: env.MF_PRIMARY_URL?.replace(/\/$/, '') ?? null,
    webDir: env.MF_WEB_DIR ?? null,
    statusDir: env.MF_STATUS_DIR ?? null,
    diskEncrypted: env.MF_DISK_ENCRYPTED ? env.MF_DISK_ENCRYPTED === 'yes' : null,
    dataRegion: env.MF_DATA_REGION?.toUpperCase() ?? null,
    venueDomain: env.MF_VENUE_DOMAIN ?? null,
    venueDnsToken: env.MF_VENUE_DNS_TOKEN ?? null,
    acmeDirectory: env.MF_ACME_DIRECTORY ?? null,
    certDir: env.MF_CERT_DIR ?? null,
    logLevel: env.MF_LOG_LEVEL,
    scryptCost: env.MF_SCRYPT_COST,
    demoSite: env.MF_DEMO === '1',
    wallet: walletKeys(env),
    ai: {
      keys: Object.fromEntries(
        (
          [
            ['anthropic', env.MF_AI_ANTHROPIC_KEY],
            ['gemini', env.MF_AI_GEMINI_KEY],
            ['openai', env.MF_AI_OPENAI_KEY],
            ['fal', env.MF_AI_FAL_KEY],
          ] as const
        ).filter(([, key]) => key),
      ),
      models: AiModels.parse(JSON.parse(env.MF_AI_MODELS ?? '{}')),
      imageModels: AiModels.parse(JSON.parse(env.MF_AI_IMAGE_MODELS ?? '{}')),
      prices: AiPrices.parse(JSON.parse(env.MF_AI_PRICES ?? '{}')),
      sellerLimitFils: env.MF_AI_SELLER_LIMIT_FILS ?? null,
      practice: env.MF_AI_PRACTICE === '1' && env.NODE_ENV !== 'production',
      practicePicture: env.MF_AI_PRACTICE_PICTURE || null,
    },
    licencePublicKey: env.MF_LICENCE_PUBLIC_KEY ?? null,
  }
}
