/** What the tests of these tools need: a computer of their own, with its own database, ports and folders. */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Settings } from './settings.ts'

export const REPOSITORY = path.resolve(import.meta.dirname, '../..')

const INSTALLED = '/usr/lib/postgresql/16/bin'

/**
 * PostgreSQL refuses to run as root, which some development containers are. Then its server programs run as the user
 * "postgres". On a continuous-integration runner and on a real computer nothing is wrapped.
 */
function databasePrograms(work: string): string {
  const real = process.env.MF_PG_BIN ?? (existsSync(INSTALLED) ? INSTALLED : '')
  if (process.getuid?.() !== 0) return real
  const wrapped = path.join(work, 'pg-bin')
  mkdirSync(wrapped)
  for (const name of ['initdb', 'pg_ctl']) {
    const script = [
      '#!/bin/sh',
      '# The folder named after -D, and the password file, must belong to who runs it.',
      'previous=',
      'for argument in "$@"; do',
      '  case $previous in -D) chown -R postgres "$(dirname "$argument")" ;; --pwfile) chown postgres "$argument" ;; esac',
      '  previous=$argument',
      'done',
      `exec runuser -u postgres -- ${path.join(real, name)} "$@"`,
    ]
    writeFileSync(path.join(wrapped, name), `${script.join('\n')}\n`)
    chmodSync(path.join(wrapped, name), 0o755)
  }
  for (const name of ['psql', 'pg_dump', 'pg_restore', 'pg_isready']) {
    writeFileSync(path.join(wrapped, name), `#!/bin/sh\nexec ${path.join(real, name)} "$@"\n`)
    chmodSync(path.join(wrapped, name), 0o755)
  }
  return wrapped
}

export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

export function workFolder(): { path: string; remove(): void } {
  const work = mkdtempSync(path.join(tmpdir(), 'mf-box-'))
  // The database user of a development container must get through.
  chmodSync(work, 0o755)
  return { path: work, remove: () => rmSync(work, { recursive: true, force: true }) }
}

export async function computer(
  work: string,
  name: string,
): Promise<{ home: string; overrides: Partial<Settings> }> {
  const folder = path.join(work, name)
  mkdirSync(folder)
  chmodSync(folder, 0o755)
  const [databasePort, appPort, httpPort, httpsPort] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
    freePort(),
  ])
  return {
    home: path.join(folder, 'home'),
    overrides: { databasePort, appPort, httpPort, httpsPort, pgBin: databasePrograms(folder) },
  }
}
