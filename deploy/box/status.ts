/** What the tools tell the app, which shows it to the owner. One JSON object per line. */
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type Kind = 'backup' | 'restore_test' | 'copy' | 'update' | 'certificate' | 'drill'
export interface Line {
  id: string
  kind: Kind
  ok: boolean
  at: string
  detail: string
  size: number | null
}

const KEPT = 500
const fileIn = (directory: string) => path.join(directory, 'status.jsonl')

export function readStatus(directory: string): Line[] {
  if (!existsSync(fileIn(directory))) return []
  return readFileSync(fileIn(directory), 'utf8')
    .split('\n')
    .flatMap((text) => {
      try {
        return [JSON.parse(text) as Line]
      } catch {
        return []
      }
    })
}

export function writeStatus(
  directory: string,
  kind: Kind,
  ok: boolean,
  detail = '',
  size: number | null = null,
): Line {
  const line: Line = {
    id: randomUUID(),
    kind,
    ok,
    at: new Date().toISOString(),
    detail: detail.slice(0, 200),
    size,
  }
  mkdirSync(directory, { recursive: true })
  appendFileSync(fileIn(directory), `${JSON.stringify(line)}\n`)
  const all = readStatus(directory)
  if (all.length > KEPT * 2) {
    writeFileSync(
      fileIn(directory),
      all
        .slice(-KEPT)
        .map((l) => `${JSON.stringify(l)}\n`)
        .join(''),
    )
  }
  return line
}
