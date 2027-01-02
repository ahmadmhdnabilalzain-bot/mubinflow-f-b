/**
 * Puts together what the Windows installer carries: the program with its Node, and PostgreSQL. Run after "pnpm build".
 *
 *   node deploy/windows/assemble.ts --out <folder> --version <name> [--no-runtimes]
 *
 * "--no-runtimes" builds only the program, which also works on Linux and is how the tests look at it.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { OWN_PACKAGES } from '../box/release.ts'

const REPOSITORY = path.resolve(import.meta.dirname, '../..')

/**
 * A hoisted install also brings the libraries of the screens, which are built already. Keeps what the server and the
 * shared packages ask for, and what those ask for.
 */
function prune(target: string): void {
  const root = path.join(target, 'node_modules')
  const wanted = new Set<string>()
  const seen = new Set<string>()
  const visit = (from: string) => {
    if (seen.has(from)) return
    seen.add(from)
    const manifest = JSON.parse(readFileSync(path.join(from, 'package.json'), 'utf8')) as Record<
      string,
      Record<string, string> | undefined
    >
    const names = Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    })
    for (const name of names) {
      // As Node looks: in the folders above, the nearest first. Our own packages are linked later.
      for (let at = from; at.startsWith(target); at = path.dirname(at)) {
        const found = path.join(at, 'node_modules', name)
        if (!existsSync(path.join(found, 'package.json'))) continue
        if (at === target) wanted.add(name)
        visit(found)
        break
      }
    }
  }
  for (const own of ['apps/api', ...OWN_PACKAGES.map((name) => `packages/${name}`)]) {
    visit(path.join(target, own))
  }
  const remove = (name: string) => rmSync(path.join(root, name), { recursive: true, force: true })
  for (const entry of readdirSync(root)) {
    if (entry.startsWith('.')) remove(entry)
    else if (!entry.startsWith('@')) {
      if (!wanted.has(entry)) remove(entry)
    } else {
      for (const name of readdirSync(path.join(root, entry))) {
        if (!wanted.has(`${entry}/${name}`)) remove(`${entry}/${name}`)
      }
      if (readdirSync(path.join(root, entry)).length === 0) remove(entry)
    }
  }
}

/** What the program needs to run. Tests and build tools stay behind. */
const PARTS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'apps/api/package.json',
  'apps/api/src',
  'apps/api/migrations',
  'apps/web/dist',
  // What the server prints and writes uses the words of the screens.
  'apps/web/src/shared/i18n/locales',
  ...OWN_PACKAGES.map((name) => `packages/${name}`),
  'scripts/load-env.ts',
  'deploy/box',
  'apps/bridge/package.json',
  'apps/bridge/src',
]

const leftOut = (file: string) =>
  /(\.test\.ts|test-support\.ts|test-authority\.ts)$|[\\/](node_modules|test)([\\/]|$)/.test(file)

/**
 * What the program asks for and would not find. The server starts without a build step, so a file left behind is only
 * noticed when it starts, at the customer's.
 */
export function missingParts(target: string): string[] {
  const missing: string[] = []
  for (const part of ['apps/api/src', 'apps/bridge/src', 'packages', 'deploy/box']) {
    const folder = path.join(target, part)
    for (const entry of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      if (!/(?<!\.d)\.ts$/.test(entry) || entry.includes('node_modules')) continue
      const file = path.join(folder, entry)
      for (const [, name = ''] of readFileSync(file, 'utf8').matchAll(IMPORTS)) {
        const own = /^@mubinflow\/([^/]+)/.exec(name)?.[1]
        const wanted = own ? path.join(target, 'packages', own) : path.resolve(path.dirname(file), name)
        if (!existsSync(wanted)) missing.push(`${path.relative(target, file)} needs ${name}`)
      }
    }
  }
  return missing
}
const IMPORTS = /^(?:import|export|\} from)\b[^'\n]*?'(\.{1,2}\/[^']+|@mubinflow\/[^']+)'/gm

export function assembleProgram(target: string): void {
  if (!existsSync(path.join(REPOSITORY, 'apps/web/dist/index.html')))
    throw new Error('Run "pnpm build" first')
  rmSync(target, { recursive: true, force: true })
  for (const part of PARTS) {
    const from = path.join(REPOSITORY, part)
    cpSync(from, path.join(target, part), {
      recursive: true,
      filter: (file) => !leftOut(path.relative(from, file) ? `${path.sep}${path.relative(from, file)}` : ''),
    })
  }
  // The libraries the server uses, in real folders: a hoisted layout has no links to break.
  execFileSync(
    'pnpm',
    [
      'install',
      '--prod',
      '--frozen-lockfile',
      '--filter',
      '@mubinflow/api...',
      '--config.node-linker=hoisted',
    ],
    { cwd: target, stdio: 'inherit', shell: process.platform === 'win32' },
  )
  prune(target)
  // Linked again on the computer it is installed on, see deploy/box/release.ts.
  rmSync(path.join(target, 'node_modules', '@mubinflow'), { recursive: true, force: true })
  for (const inner of ['apps/api', 'apps/web', ...OWN_PACKAGES.map((name) => `packages/${name}`)]) {
    rmSync(path.join(target, inner, 'node_modules'), { recursive: true, force: true })
  }
  const missing = missingParts(target)
  if (missing.length > 0) throw new Error(`The package is not complete:\n${missing.join('\n')}`)
}

async function download(url: string, file: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  writeFileSync(file, data)
  return createHash('sha256').update(data).digest('hex')
}

function unzip(archive: string, into: string): void {
  mkdirSync(into, { recursive: true })
  // Windows' own tar reads zip files.
  if (process.platform === 'win32') execFileSync('tar', ['-xf', archive, '-C', into])
  else execFileSync('unzip', ['-q', archive, '-d', into])
}

/** Node for Windows, checked against the list of sums that nodejs.org publishes beside it. */
export async function fetchNode(version: string, into: string, work: string): Promise<void> {
  const base = `https://nodejs.org/dist/v${version}`
  const name = `node-v${version}-win-x64`
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text()
  const expected = sums
    .split('\n')
    .find((line) => line.endsWith(`  ${name}.zip`))
    ?.split(' ')[0]
  if (!expected) throw new Error(`nodejs.org lists no sum for ${name}.zip`)
  const archive = path.join(work, `${name}.zip`)
  if ((await download(`${base}/${name}.zip`, archive)) !== expected)
    throw new Error('Node download is damaged')
  unzip(archive, work)
  rmSync(into, { recursive: true, force: true })
  mkdirSync(into, { recursive: true })
  cpSync(path.join(work, name, 'node.exe'), path.join(into, 'node.exe'))
  cpSync(path.join(work, name, 'LICENSE'), path.join(into, 'LICENSE'))
}

async function fetchPostgres(url: string, sha256: string, into: string, work: string): Promise<void> {
  const archive = path.join(work, 'postgresql.zip')
  const sum = await download(url, archive)
  if (sha256 && sum !== sha256) throw new Error(`PostgreSQL download is not the pinned one: ${sum}`)
  if (!sha256) process.stdout.write(`PostgreSQL has no pinned sum yet. This download has sha256 ${sum}\n`)
  unzip(archive, work)
  rmSync(into, { recursive: true, force: true })
  // Only the server and its programs: no pgAdmin, no manuals.
  for (const part of ['bin', 'lib', 'share']) {
    cpSync(path.join(work, 'pgsql', part), path.join(into, part), { recursive: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, version: { type: 'string' }, 'no-runtimes': { type: 'boolean' } },
  })
  if (!values.out || !values.version || !/^[\w.-]+$/.test(values.version)) {
    throw new Error('Use: assemble.ts --out <folder> --version <name>')
  }
  const out = path.resolve(values.out)
  const release = path.join(out, 'release')
  assembleProgram(release)
  writeFileSync(path.join(release, 'VERSION'), values.version)
  if (!values['no-runtimes']) {
    const versions = JSON.parse(readFileSync(path.join(import.meta.dirname, 'versions.json'), 'utf8')) as {
      node: string
      postgresUrl: string
      postgresSha256: string
    }
    const work = path.join(out, 'downloads')
    mkdirSync(work, { recursive: true })
    await fetchNode(versions.node, path.join(release, 'node'), work)
    await fetchPostgres(versions.postgresUrl, versions.postgresSha256, path.join(out, 'pgsql'), work)
  }
  process.stdout.write(`Assembled ${readdirSync(release).join(', ')} in ${release}\n`)
}
