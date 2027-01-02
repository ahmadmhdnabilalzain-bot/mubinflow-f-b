import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { StatusLine } from '@mubinflow/contracts'

/**
 * Reads what the backup and update tools wrote. One JSON object per line in files ending in ".jsonl". A line that cannot
 * be read, such as one still being written, is left for the next time.
 */
export async function readStatusLines(directory: string): Promise<StatusLine[]> {
  const names = await readdir(directory).catch(() => [])
  const lines: StatusLine[] = []
  for (const name of names.filter((n) => n.endsWith('.jsonl')).sort()) {
    const text = await readFile(path.join(directory, name), 'utf8').catch(() => '')
    for (const line of text.split('\n')) {
      const read = StatusLine.safeParse(parseJson(line))
      if (read.success) lines.push(read.data)
    }
  }
  return lines
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
