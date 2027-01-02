import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Bridge, pair } from './bridge.ts'
import { type CallerBox, watchCallerBox } from './caller-id.ts'
import { discover } from './discover.ts'

const USAGE = `MubinFlow bridge: connects printers, the card terminal and the scale to MubinFlow.

  Connect once:  node src/main.ts --server http://192.168.1.10:4000 --code 12345678
  Then run:      node src/main.ts
  Options:       --data <folder>  where the connection is kept (default ~/.mubinflow-bridge)
                 --connect-only   connect and stop, as the installers do
  Caller ID box: --caller-id <port> --caller-url <address> --caller-key <secret>
                 as shown under Settings, Messages, Phone system. Kept for the next start.`

const { values } = parseArgs({
  options: {
    server: { type: 'string' },
    code: { type: 'string' },
    data: { type: 'string' },
    'connect-only': { type: 'boolean' },
    'caller-id': { type: 'string' },
    'caller-url': { type: 'string' },
    'caller-key': { type: 'string' },
    help: { type: 'boolean' },
  },
})
const say = (message: string) => process.stdout.write(`${new Date().toISOString()} ${message}\n`)
const dir = values.data ?? path.join(homedir(), '.mubinflow-bridge')
const file = path.join(dir, 'connection.json')
if (values.help || (!values.code && !existsSync(file))) {
  process.stdout.write(`${USAGE}\n`)
  process.exit(values.help ? 0 : 1)
}

if (values.code) {
  if (!values.server) throw new Error('Give the address too: --server http://...')
  const server = values.server.replace(/\/$/, '')
  const { token, name } = await pair(server, values.code).catch((error: Error) => {
    // A person is reading this: one line, not where in the program it happened.
    process.stderr.write(
      `${error.message === 'fetch failed' ? `Nothing answers at ${server}` : error.message}\n`,
    )
    process.exit(1)
  })
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, JSON.stringify({ server, token }), { mode: 0o600 })
  chmodSync(file, 0o600)
  say(`Connected as "${name}".`)
}
const callerFile = path.join(dir, 'caller-id.json')
const { 'caller-id': port, 'caller-url': url, 'caller-key': key } = values
if (port || url || key) {
  if (!port || !url || !key)
    throw new Error('A caller ID box needs --caller-id, --caller-url and --caller-key')
  mkdirSync(dir, { recursive: true })
  writeFileSync(callerFile, JSON.stringify({ port, url, key }), { mode: 0o600 })
  chmodSync(callerFile, 0o600)
}
if (values['connect-only']) process.exit(0)

const connection = JSON.parse(readFileSync(file, 'utf8')) as { server: string; token: string }
const bridge = new Bridge({
  ...connection,
  ...(values.server ? { server: values.server.replace(/\/$/, '') } : {}),
  dir,
  discover,
  log: say,
})
bridge.start()
if (existsSync(callerFile)) watchCallerBox(JSON.parse(readFileSync(callerFile, 'utf8')) as CallerBox, say)
say(`Looking after the printers of ${values.server ?? connection.server}`)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    bridge.stop().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  })
}
