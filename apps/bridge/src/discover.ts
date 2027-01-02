import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import type { Found } from './types.ts'

const run = promisify(execFile)

const lines = async (command: string, args: string[]) =>
  run(command, args, { timeout: 10_000 }).then(
    ({ stdout }) =>
      stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    () => [],
  )

const files = async (dir: string, pattern: RegExp) =>
  readdir(dir).then(
    (names) => names.filter((n) => pattern.test(n)).map((n) => `${dir}/${n}`),
    () => [],
  )

async function onThisComputer(): Promise<Found[]> {
  const found =
    (connection: Found['connection']) =>
    (address: string): Found => ({ connection, address, name: address })
  if (process.platform === 'win32') {
    const shell = (script: string) => lines('powershell.exe', ['-NoProfile', '-Command', script])
    return [
      ...(await shell('Get-Printer | ForEach-Object Name')).map(found('system')),
      ...(await shell('[System.IO.Ports.SerialPort]::GetPortNames()')).map(found('serial')),
    ]
  }
  return [
    ...(await lines('lpstat', ['-e'])).map(found('system')),
    ...(await files('/dev/usb', /^lp\d+$/)).map(found('usb')),
    ...(await files('/dev', /^(lp\d+|ttyUSB\d+|ttyACM\d+|cu\.usb.*)$/)).map((a) =>
      found(/\/lp\d+$/.test(a) ? 'usb' : 'serial')(a),
    ),
  ]
}

const answers = (host: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port: 9100 })
    const done = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(400, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })

/** Network printers listen on port 9100. Only the local network the computer is on is asked. */
async function onTheNetwork(): Promise<Found[]> {
  const mine = Object.values(networkInterfaces())
    .flat()
    .filter(
      (i) =>
        i?.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
    )
  const hosts = [
    ...new Set(
      mine.flatMap((i) => {
        const base = (i?.address ?? '').split('.').slice(0, 3).join('.')
        return Array.from({ length: 254 }, (_, n) => `${base}.${n + 1}`)
      }),
    ),
  ].slice(0, 1_016)
  const found: Found[] = []
  for (let i = 0; i < hosts.length; i += 64) {
    const batch = hosts.slice(i, i + 64)
    const up = await Promise.all(batch.map(answers))
    for (const [n, host] of batch.entries()) {
      if (up[n]) found.push({ connection: 'network', address: `${host}:9100`, name: `Printer at ${host}` })
    }
  }
  return found
}

export async function discover(): Promise<Found[]> {
  const [local, network] = await Promise.all([onThisComputer(), onTheNetwork()])
  return [...network, ...local].slice(0, 100)
}
