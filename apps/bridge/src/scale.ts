import { execFile } from 'node:child_process'
import { open } from 'node:fs/promises'
import { promisify } from 'node:util'
import { isPortAddress } from './address.ts'
import { NotPrinted } from './printer.ts'
import type { Connection } from './types.ts'

const run = promisify(execFile)
const WAIT_MS = 3_000

/**
 * The weight in grams in what a scale sends. Most counter scales send lines such as "ST,GS,+  0.350kg" or "  350 g".
 * "US" marks a reading that is still moving.
 */
export function readWeight(line: string): number | null {
  if (/\bUS\b/.test(line)) return null
  const found = /([+-]?\s*\d+(?:\.\d+)?)\s*(kg|g)\b/i.exec(line)
  if (!found) return null
  const grams = Math.round(
    Number(found[1]?.replace(/\s/g, '')) * (found[2]?.toLowerCase() === 'kg' ? 1_000 : 1),
  )
  return grams >= 0 ? grams : null
}

async function setUp(port: string): Promise<void> {
  // mode.com itself, never through cmd: a command line would read the address as commands.
  if (process.platform === 'win32') await run('mode.com', [port, 'BAUD=9600', 'PARITY=n', 'DATA=8', 'STOP=1'])
  else await run('stty', [process.platform === 'darwin' ? '-f' : '-F', port, '9600', 'raw', '-echo'])
}

export async function weigh(connection: Connection, where: string): Promise<number> {
  if (connection === 'test') return 350
  if (!isPortAddress(where)) throw new NotPrinted('This is not a port')
  await setUp(where).catch(() => {})
  const file = process.platform === 'win32' && /^COM\d+$/i.test(where) ? `\\\\.\\${where}` : where
  const handle = await open(file, 'r').catch((error: Error) => {
    throw new NotPrinted(error.message)
  })
  const stream = handle.createReadStream({ encoding: 'latin1' })
  try {
    return await new Promise<number>((resolve, reject) => {
      let text = ''
      const give = setTimeout(() => reject(new NotPrinted('The scale sent no steady weight')), WAIT_MS)
      stream.on('error', reject)
      stream.on('data', (chunk) => {
        text += chunk
        // Only whole lines: half a line could read as a lighter weight.
        for (const line of text.split(/[\r\n]+/).slice(0, -1)) {
          const grams = readWeight(line)
          if (grams === null) continue
          clearTimeout(give)
          resolve(grams)
        }
        text = text.slice(-200)
      })
    })
  } finally {
    stream.destroy()
  }
}
