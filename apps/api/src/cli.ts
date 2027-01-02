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

const commands: Record<string, () => Promise<void>> = {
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
      say(`These venue servers went on working after the backup. Connect them again: ${venues.join(', ')}`)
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
  seed: async () => {
    await runMigrate()
    const { seedDemo } = await import('./demo/index.ts')
    await seedDemo(config, say)
  },
}

const command = commands[process.argv[2] ?? '']
if (!command) {
  say(`Usage: node src/cli.ts <${Object.keys(commands).join('|')}>`)
  process.exitCode = 1
} else {
  await command()
}
