import { writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { loadEnv } from '../../../scripts/load-env.ts'
import { loadConfig } from './platform/config.ts'
import { generateTypes } from './platform/generate-types.ts'
import { createDatabaseIfMissing, migrate } from './platform/migrate.ts'

loadEnv()

const config = loadConfig()
/** Who owns the database. Only the steps that change its structure need to know. */
const owner = (): string => {
  if (!config.adminDatabaseUrl) throw new Error('Set MF_ADMIN_DATABASE_URL, the owner of the database')
  return config.adminDatabaseUrl
}
const say = (text: string) => process.stdout.write(`${text}\n`)

async function runMigrate() {
  await createDatabaseIfMissing(owner())
  const applied = await migrate(owner(), config.databaseUrl)
  say(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date')
}

async function runReset() {
  if (config.env === 'production') throw new Error('Refusing to reset a production database')
  const url = new URL(owner())
  const name = url.pathname.slice(1)
  url.pathname = '/postgres'
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  await client.query(`drop database if exists ${client.escapeIdentifier(name)} with (force)`)
  await client.end()
  await runMigrate()
}

async function seedKind(kind: string) {
  if (kind === 'restaurant') await (await import('./demo/index.ts')).seedDemo(config, say)
  else await (await import('./demo/venues.ts')).seedVenue(config, kind as 'cafe', say)
}

/** Builds a demo installation afresh, for the night. Refuses where anything real may live. */
async function runDemoReset() {
  const { refusal } = await import('./demo/reset.ts')
  const no = await refusal(process.env.MF_DEMO, owner())
  if (no) throw new Error(no)
  const url = new URL(owner())
  const name = url.pathname.slice(1)
  url.pathname = '/postgres'
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  await client.query(`drop database if exists ${client.escapeIdentifier(name)} with (force)`)
  await client.end()
  await runMigrate()
  const { DEMO_KINDS } = await import('./demo/venues.ts')
  for (const kind of DEMO_KINDS) await seedKind(kind)
}

const commands: Record<string, () => Promise<void>> = {
  'demo-reset': runDemoReset,
  migrate: runMigrate,
  reset: runReset,
  types: async () => {
    await runMigrate()
    const file = path.resolve(import.meta.dirname, 'platform/db-types.ts')
    writeFileSync(file, await generateTypes(owner()))
    say(`Wrote ${path.relative(process.cwd(), file)}`)
  },
  restored: async () => {
    const { afterRestore } = await import('./restored.ts')
    const venues = await afterRestore(config)
    say('Invoices go on with a new prefix, because sales after this backup may have used the next numbers.')
    if (venues.length)
      say(
        `These venue servers send back what they hold when they next connect. Leave them on: ${venues.join(', ')}`,
      )
  },
  // Asked by the update tools: a new version is never put in while a till has an open shift.
  busy: async () => {
    const { howBusy } = await import('./busy.ts')
    say(JSON.stringify(await howBusy(config)))
  },
  // The server of a venue is also its printing computer. Asked by the tools in deploy/box.
  'own-bridge': async () => {
    const { ownBridgeCode } = await import('./own-bridge.ts')
    say(JSON.stringify(await ownBridgeCode(config)))
  },
  // A venue that ran on its own moves to the cloud: move-out on its server, move-in on the cloud.
  'move-out': async () => {
    const file = process.argv[3]
    if (!file) throw new Error('Say where to write: node src/cli.ts move-out <file>')
    const { moveOut } = await import('./move.ts')
    const moved = await moveOut(config, path.resolve(file))
    say(`${moved.company}: ${moved.rows} records and ${moved.files} files written to ${file}`)
    if (moved.missingFiles) say(`${moved.missingFiles} files are listed but were not found on this server`)
    say(`Password of the file, needed once on the cloud: ${moved.password}`)
    say('Switch this server off now: what is sold on it after this moment does not move.')
  },
  'move-in': async () => {
    const file = process.argv[3]
    const password = process.env.MF_MOVE_PASSWORD
    if (!file || !password) throw new Error('MF_MOVE_PASSWORD=<password> node src/cli.ts move-in <file>')
    const { moveIn } = await import('./move.ts')
    const moved = await moveIn(config, path.resolve(file), password)
    say(`${moved.company} is here: ${moved.rows} records and ${moved.files} files`)
  },
  'operator-owner': async () => {
    const [email, ...name] = process.argv.slice(3)
    if (!email?.includes('@') || name.length === 0)
      throw new Error('Give an email and a name: operator-owner a@b.ae Sara')
    const { createOperatorOwner } = await import('./operator-account.ts')
    say(
      `Sign in at /operator/login with ${email} and this password: ${await createOperatorOwner(config, email, name.join(' '))}`,
    )
    say('Change it after signing in. Two-step sign-in is set up at the first sign-in.')
  },
  // For whoever has the server itself when nobody can get in: node src/cli.ts recover owner@example.com
  recover: async () => {
    const email = process.argv[3]
    if (!email) throw new Error('Give the email address: node src/cli.ts recover <email>')
    const { buildApp } = await import('./app.ts')
    const { recoverFromServer } = await import('./modules/identity/index.ts')
    const app = await buildApp(config)
    try {
      const accounts = await recoverFromServer(app.services, email)
      if (accounts.length === 0) say('No account has this email address')
      for (const a of accounts) {
        say(`${a.companyName}: ${a.name} can sign in with the temporary password ${a.password}`)
        say('Two-step sign-in is off. Change the password and turn it on again under My account.')
      }
    } finally {
      await app.close()
    }
  },
  // pnpm seed [all|restaurant|cafeteria|cafe|fine_dining|bar|nightclub|hotel|bakery|cloud_kitchen]
  seed: async () => {
    await runMigrate()
    const { DEMO_KINDS } = await import('./demo/venues.ts')
    const kind = process.argv.slice(3).find((a) => a !== '--') ?? 'restaurant'
    if (kind !== 'all' && !(DEMO_KINDS as readonly string[]).includes(kind)) {
      say(`Choose one of: all, ${DEMO_KINDS.join(', ')}`)
      process.exitCode = 1
      return
    }
    for (const each of kind === 'all' ? DEMO_KINDS : [kind]) await seedKind(each)
  },
}

const command = commands[process.argv[2] ?? '']
if (!command) {
  say(`Usage: node src/cli.ts <${Object.keys(commands).join('|')}>`)
  process.exitCode = 1
} else {
  await command()
}
