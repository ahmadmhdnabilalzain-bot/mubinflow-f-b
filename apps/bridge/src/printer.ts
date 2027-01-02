import { execFile } from 'node:child_process'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { connect, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { isPortAddress, isPrinterName } from './address.ts'
import type { Connection, Status } from './types.ts'

const run = promisify(execFile)
const CONNECT_MS = 2_500
const STATUS_MS = 500
const SEND_MS = 20_000
const ATTEMPTS = 2
const CLOSE_MS = 2_000

/** Nothing reached the printer, so printing it elsewhere cannot make a second copy. */
export class NotPrinted extends Error {
  readonly status: Status
  constructor(message: string, status: Status = 'offline') {
    super(message)
    this.status = status
  }
}

const open_ = (host: string, port: number): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = connect({ host, port })
    const give = setTimeout(() => {
      socket.destroy()
      reject(new Error('The printer does not answer'))
    }, CONNECT_MS)
    socket.once('connect', () => {
      clearTimeout(give)
      socket.removeAllListeners('error')
      // A later error is seen by the write that meets it.
      socket.on('error', () => {})
      resolve(socket)
    })
    socket.once('error', (error) => {
      clearTimeout(give)
      reject(error)
    })
  })

/** DLE EOT n: the printer says how it is at once, even while printing. Many cheap ones never answer. */
function ask(socket: Socket, n: 2 | 4): Promise<number | null> {
  return new Promise((resolve) => {
    const done = (value: number | null) => {
      clearTimeout(timer)
      socket.off('data', read)
      resolve(value)
    }
    const read = (data: Buffer) => done(data[0] ?? null)
    const timer = setTimeout(() => done(null), STATUS_MS)
    socket.on('data', read)
    socket.write(Uint8Array.of(0x10, 0x04, n))
  })
}

export async function statusOf(socket: Socket): Promise<Status> {
  const paper = await ask(socket, 4)
  if (paper === null) return 'unknown'
  if (paper & 0x60) return 'no_paper'
  const offline = await ask(socket, 2)
  if (offline !== null && offline & 0x04) return 'cover_open'
  return paper & 0x0c ? 'paper_low' : 'ok'
}

const address = (value: string): [string, number] => {
  const [host = '', port] = value.split(':')
  return [host, port ? Number(port) : 9100]
}

async function overNetwork(where: string, bytes: Uint8Array): Promise<Status> {
  const [host, port] = address(where)
  let socket: Socket | null = null
  for (let attempt = 1; !socket; attempt++) {
    try {
      socket = await open_(host, port)
    } catch (error) {
      if (attempt >= ATTEMPTS) throw new NotPrinted((error as Error).message)
    }
  }
  try {
    const status = await statusOf(socket)
    if (status === 'no_paper') throw new NotPrinted('The printer has no paper', status)
    if (status === 'cover_open') throw new NotPrinted('The printer cover is open', status)
    await new Promise<void>((resolve, reject) => {
      const give = setTimeout(() => reject(new Error('The printer stopped taking data')), SEND_MS)
      socket.write(bytes, (error) => {
        clearTimeout(give)
        if (error) reject(error)
        else resolve()
      })
    })
    // Until the printer has closed its side the page may still be on the way.
    await new Promise<void>((resolve) => {
      const give = setTimeout(resolve, CLOSE_MS)
      socket.once('close', () => {
        clearTimeout(give)
        resolve()
      })
      socket.end()
    })
    return status
  } finally {
    socket.destroy()
  }
}

/** A printer on a USB or serial port is a file one can write to. */
async function toPort(where: string, bytes: Uint8Array): Promise<void> {
  const file = process.platform === 'win32' && /^COM\d+$/i.test(where) ? `\\\\.\\${where}` : where
  const handle = await open(file, 'r+').catch((error: Error) => {
    throw new NotPrinted(error.message)
  })
  try {
    await handle.write(bytes)
  } finally {
    await handle.close()
  }
}

/** A printer the computer knows by name: CUPS on Linux and macOS, the print spooler on Windows, both without changes. */
async function toSystem(name: string, bytes: Uint8Array): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'mf-print-'))
  const file = path.join(dir, 'page.bin')
  try {
    await writeFile(file, bytes)
    if (process.platform === 'win32') {
      const script = fileURLToPath(new URL('./windows-raw-print.ps1', import.meta.url))
      await run('powershell.exe', [
        ...['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
        ...['-Printer', name, '-File', file],
      ])
    } else {
      await run('lp', ['-d', name, '-o', 'raw', file])
    }
  } catch (error) {
    // The spooler refused it, so nothing was queued.
    throw new NotPrinted((error as Error).message)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Sends a page. Returns what the printer said about itself. Throws NotPrinted when nothing reached it. */
export async function print(connection: Connection, where: string, bytes: Uint8Array): Promise<Status> {
  if (connection === 'network') return overNetwork(where, bytes)
  const fits = connection === 'system' ? isPrinterName(where) : isPortAddress(where)
  if (!fits) throw new NotPrinted('This is not a port or a printer')
  if (connection === 'system') await toSystem(where, bytes)
  else await toPort(where, bytes)
  return 'unknown'
}
