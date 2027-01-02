/**
 * A form is filled in anew and equals a record of the last minutes whose answer that screen never saw: perhaps the
 * same thing again. The use case asks instead of saving.
 */
import { SAVED_LATELY_MINUTES } from '@mubinflow/core'
import type { Ctx } from './context.ts'
import { conflict } from './errors.ts'

interface Saved {
  sendingKey: string | null
  at: string
  by: string | null
}

export interface Asking {
  sendingKey?: string | null | undefined
  seenKeys?: readonly string[] | undefined
  another?: boolean | undefined
}

/** Whether there is anything to look for: a screen is sending, and was not told to save another one. */
export const mayRepeat = (input: Asking): boolean => Boolean(input.sendingKey) && !input.another

export const savedSince = (ctx: Ctx): string =>
  new Date(ctx.now.getTime() - SAVED_LATELY_MINUTES * 60_000).toISOString()

/** Refuses when one of these equal records is news to the screen that sends. */
export function askIfSaved(input: Asking, equal: readonly Saved[]): void {
  const seen = new Set(input.seenKeys)
  const found = equal.find((s) => s.sendingKey && !seen.has(s.sendingKey))
  if (!found) return
  throw conflict('saved_lately', 'This looks saved already. Say whether it is another one', {
    key: found.sendingKey,
    at: found.at,
    by: found.by,
  })
}
