/**
 * The bridge of a venue server that runs in Docker (compose service "bridge"): connects itself once the restaurant is
 * set up, then prints to the printers on the network.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { connectBridge, connected } from './bridge.ts'
import { run } from './database.ts'

const release = path.resolve(import.meta.dirname, '../..')
const data = '/bridge'

async function connect(): Promise<boolean> {
  if (connected(data)) return true
  const { code: ended, out } = await run(process.execPath, [
    path.join(release, 'apps/api/src/cli.ts'),
    'own-bridge',
  ])
  if (ended !== 0) return false
  const { code } = JSON.parse(out.trim().split('\n').at(-1) ?? '') as { code: string | null }
  if (!code) return false
  await connectBridge(release, 'http://app:4000', code, data)
  return true
}

process.once('SIGTERM', () => process.exit(0))
// A server on the internet has no printers beside it, and simply never connects.
while (!(await connect().catch(() => false))) await new Promise((resolve) => setTimeout(resolve, 30_000))
const bridge = spawn(process.execPath, [path.join(release, 'apps/bridge/src/main.ts'), '--data', data], {
  stdio: 'inherit',
})
bridge.on('exit', (code) => process.exit(code ?? 1))
process.once('SIGTERM', () => bridge.kill('SIGTERM'))
