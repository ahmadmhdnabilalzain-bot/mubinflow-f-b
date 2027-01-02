import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Result } from './types.ts'

const KEEP = 2_000

/**
 * What this computer already did, written before and after each job. This is what makes a page print once when the
 * program is closed or the power fails: a job that was started and never finished may be on paper, so it is not printed
 * again by itself.
 */
export class Journal {
  readonly #file: string
  readonly #jobs = new Map<string, Result | null>()

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true })
    this.#file = path.join(dir, 'journal.jsonl')
    if (!existsSync(this.#file)) return
    for (const line of readFileSync(this.#file, 'utf8').split('\n')) {
      try {
        const { id, result } = JSON.parse(line) as { id: string; result: Result | null }
        this.#jobs.set(id, result)
      } catch {
        // The last line of a computer that lost power in the middle of writing it.
      }
    }
    const kept = [...this.#jobs].slice(-KEEP)
    writeFileSync(
      `${this.#file}.tmp`,
      kept.map(([id, result]) => `${JSON.stringify({ id, result })}\n`).join(''),
    )
    renameSync(`${this.#file}.tmp`, this.#file)
  }

  /** undefined: never seen. null: started, outcome unknown. */
  of(id: string): Result | null | undefined {
    return this.#jobs.get(id)
  }

  started(id: string): void {
    this.#write(id, null)
  }

  finished(id: string, result: Result): void {
    this.#write(id, result)
  }

  #write(id: string, result: Result | null): void {
    this.#jobs.set(id, result)
    appendFileSync(this.#file, `${JSON.stringify({ id, result })}\n`, { flush: true })
  }
}
