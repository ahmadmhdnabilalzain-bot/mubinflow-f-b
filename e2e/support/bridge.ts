import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Bridge, pair } from '../../apps/bridge/src/bridge.ts'

/** The real bridge program, connected with a code as a person would do it. */
export async function bridgeFor(server: string, code: string) {
  const { token } = await pair(server, code)
  const bridge = new Bridge({ server, token, dir: mkdtempSync(path.join(tmpdir(), 'mf-e2e-bridge-')) })
  bridge.start()
  return bridge
}
