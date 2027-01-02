/**
 * The server's own bridge to the printers (apps/bridge), so that a venue installs once: it connects itself when the
 * restaurant is set up and is kept running beside the app. Printers on other computers use the bridge's own installer.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { command, KeptProcess, nodeOf } from './app.ts'
import { must, run } from './database.ts'
import { folders, type Settings } from './settings.ts'

const program = (release: string) => path.join(release, 'apps', 'bridge', 'src', 'main.ts')

/** Connects with a code from the app, and stops. */
export async function connectBridge(
  release: string,
  server: string,
  code: string,
  data: string,
): Promise<void> {
  const args = [program(release), '--server', server, '--code', code, '--data', data, '--connect-only']
  await must(run(nodeOf(release), args), 'bridge')
}

export const connected = (data: string) => existsSync(path.join(data, 'connection.json'))

export class OwnBridge {
  readonly #settings: Settings
  readonly #process: KeptProcess

  constructor(settings: Settings) {
    this.#settings = settings
    this.#process = new KeptProcess(path.join(folders(settings.home).logs, 'bridge.log'))
  }

  get running(): boolean {
    return this.#process.running
  }

  /** Called now and then: does nothing once the bridge runs. */
  async keep(release: string): Promise<void> {
    if (this.running || !existsSync(program(release))) return
    const data = folders(this.#settings.home).bridge
    if (!connected(data)) {
      const out = await command(this.#settings, release, 'own-bridge')
      const { code } = JSON.parse(out.trim().split('\n').at(-1) ?? '') as { code: string | null }
      if (!code) return
      await connectBridge(release, `http://127.0.0.1:${this.#settings.appPort}`, code, data)
    }
    this.#process.launch({
      program: nodeOf(release),
      args: [program(release), '--data', data],
      env: {},
      cwd: release,
    })
  }

  stop(): Promise<void> {
    return this.#process.stop()
  }
}
