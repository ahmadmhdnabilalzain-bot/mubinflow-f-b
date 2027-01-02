/**
 * Puts together what the installers of the bridge carry: the bridge program, which has no libraries, and for Windows
 * its Node. The same Node, fetched and checked the same way, as the server's installer (assemble.ts).
 *
 *   node deploy/windows/bridge-assemble.ts --out <folder> --version <name> [--no-runtimes]
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fetchNode } from './assemble.ts'

const REPOSITORY = path.resolve(import.meta.dirname, '../..')

const { values } = parseArgs({
  options: { out: { type: 'string' }, version: { type: 'string' }, 'no-runtimes': { type: 'boolean' } },
})
if (!values.out || !values.version || !/^[\w.-]+$/.test(values.version)) {
  throw new Error('Use: bridge-assemble.ts --out <folder> --version <name>')
}
const out = path.resolve(values.out)
const release = path.join(out, 'bridge')
const versions = JSON.parse(readFileSync(path.join(import.meta.dirname, 'versions.json'), 'utf8')) as {
  node: string
}

rmSync(release, { recursive: true, force: true })
mkdirSync(release, { recursive: true })
for (const part of ['package.json', 'src']) {
  cpSync(path.join(REPOSITORY, 'apps/bridge', part), path.join(release, part), { recursive: true })
}
writeFileSync(path.join(release, 'VERSION'), values.version)
// The Linux script reads which Node to fetch from here.
writeFileSync(path.join(release, 'NODE_VERSION'), versions.node)
cpSync(path.join(REPOSITORY, 'deploy/bridge/install.sh'), path.join(out, 'install.sh'))
if (!values['no-runtimes']) {
  const work = path.join(out, 'downloads')
  mkdirSync(work, { recursive: true })
  await fetchNode(versions.node, path.join(out, 'node'), work)
}
process.stdout.write(`Assembled the bridge in ${out}\n`)
