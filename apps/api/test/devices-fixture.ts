import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { devicesApi, identityApi, type PeripheralInput, type PrintRoute } from '@mubinflow/contracts'
import { Bridge, pair } from '../../bridge/src/bridge.ts'
import { testTerminal } from '../../bridge/src/terminal.ts'
import type { Client } from './harness.ts'

/** A real bridge program, paired with the server it should look after. */
export async function startBridge(
  server: { http: { server: { address(): unknown } } },
  owner: Client,
  branchId: string,
) {
  const url = `http://127.0.0.1:${(server.http.server.address() as AddressInfo).port}`
  const { pairingCode, device } = await owner.call(identityApi.createDevice, {
    body: { name: 'Back office PC', kind: 'bridge' },
    branchId,
  })
  const { token } = await pair(url, pairingCode)
  const dir = mkdtempSync(path.join(tmpdir(), 'mf-bridge-'))
  const fresh = () => new Bridge({ server: url, token, dir, terminal: testTerminal(20) })
  let bridge = fresh()
  return {
    id: device.id,
    token,
    url,
    dir,
    /** Takes what is waiting and finishes it, until there is nothing more. */
    async work(): Promise<void> {
      for (let i = 0; i < 10; i++) {
        const taken = await bridge.poll()
        await bridge.idle()
        if (!taken) return
      }
    },
    get running() {
      return bridge
    },
    /** As after a power cut: a new program with only what was written down. */
    restart(): void {
      bridge = fresh()
    },
    close: () => rmSync(dir, { recursive: true, force: true }),
  }
}

export const route = (use: PrintRoute['use'], more: Partial<PrintRoute> = {}): PrintRoute => ({
  use,
  stationIds: [],
  areas: [],
  channels: [],
  tillIds: [],
  copies: 1,
  ...more,
})

export const addPrinter = (
  owner: Client,
  name: string,
  address: string,
  more: Partial<PeripheralInput> = {},
) =>
  owner.call(devicesApi.addPeripheral, {
    body: { kind: 'printer', name, connection: 'network', address, routes: [], ...more },
  })
