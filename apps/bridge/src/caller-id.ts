import { execFile } from 'node:child_process'
import { open } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { isPortAddress } from './address.ts'

/**
 * Listens to a caller ID box on a serial or USB port and tells the server's phone line who is ringing. The server
 * reads the line; all that is done here is to pick out the ones with a number.
 */
const run = promisify(execFile)
const AGAIN_MS = 5_000

export interface CallerBox {
  port: string
  /** The address and secret shown when the box is added under Settings, Messages, Phone system. */
  url: string
  key: string
}

export async function tell(box: CallerBox, text: string): Promise<boolean> {
  if (!/\bNMBR\b/.test(text)) return false
  const response = await fetch(box.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-mf-key': box.key },
    body: JSON.stringify({ text: text.slice(0, 500) }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`The phone line answered ${response.status}`)
  return true
}

async function listen(box: CallerBox, log: (message: string) => void): Promise<void> {
  const windows = process.platform === 'win32'
  // mode.com itself, never through cmd: a command line would read the address as commands.
  await (windows
    ? run('mode.com', [box.port, 'BAUD=9600', 'PARITY=n', 'DATA=8', 'STOP=1'])
    : run('stty', [process.platform === 'darwin' ? '-f' : '-F', box.port, '9600', 'raw', '-echo'])
  ).catch(() => {})
  const file = windows && /^COM\d+$/i.test(box.port) ? `\\\\.\\${box.port}` : box.port
  const handle = await open(file, 'r')
  const input = handle.createReadStream({ encoding: 'latin1' })
  try {
    for await (const text of createInterface({ input })) {
      await tell(box, text).catch((error: Error) => log(`A call was not passed on: ${error.message}`))
    }
  } finally {
    input.destroy()
  }
}

/** Keeps listening until stopped, also after the box was unplugged. */
export function watchCallerBox(box: CallerBox, log: (message: string) => void): () => void {
  if (!isPortAddress(box.port)) throw new Error('The caller ID box needs the name of a port, such as COM3')
  let running = true
  void (async () => {
    while (running) {
      await listen(box, log).catch((error: Error) => log(`Caller ID box: ${error.message}`))
      if (running) await new Promise((resolve) => setTimeout(resolve, AGAIN_MS).unref())
    }
  })()
  return () => {
    running = false
  }
}
