import { open } from 'node:fs/promises'
import { connect } from 'node:net'
import { isPortAddress } from './address.ts'
import { NotPrinted } from './printer.ts'
import type { Connection } from './types.ts'

/**
 * Rings a guest buzzer through its transmitter. Transmitters differ; this is the plainest way, and the one to change
 * for another make: the buzzer's number as one line of text, over the network, USB or a serial port.
 */
export const line = (buzzer: number): string => `${buzzer}\r\n`

const WAIT_MS = 3_000

function overNetwork(where: string, text: string): Promise<void> {
  const [host = '', port] = where.split(':')
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: port ? Number(port) : 9100 })
    const fail = (message: string) => {
      socket.destroy()
      reject(new NotPrinted(message))
    }
    const give = setTimeout(() => fail('The transmitter does not answer'), WAIT_MS)
    socket.once('error', (error) => {
      clearTimeout(give)
      fail(error.message)
    })
    socket.once('connect', () =>
      socket.end(text, () => {
        clearTimeout(give)
        resolve()
      }),
    )
  })
}

export async function buzz(connection: Connection, where: string, buzzer: number): Promise<void> {
  if (connection === 'test') return
  if (connection === 'network') return overNetwork(where, line(buzzer))
  if (!isPortAddress(where)) throw new NotPrinted('This is not a port')
  const file = process.platform === 'win32' && /^COM\d+$/i.test(where) ? `\\\\.\\${where}` : where
  const handle = await open(file, 'r+').catch((error: Error) => {
    throw new NotPrinted(error.message)
  })
  try {
    await handle.write(line(buzzer))
  } finally {
    await handle.close()
  }
}
