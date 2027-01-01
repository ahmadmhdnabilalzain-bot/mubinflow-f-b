import type { RawData } from 'ws'
import type { z } from 'zod'

/** Reads a message from the line. Null for anything that is not one of ours, so bad input never stops the server. */
export function readMessage<T extends z.ZodType>(schema: T, raw: RawData): z.output<T> | null {
  try {
    return schema.parse(JSON.parse(raw.toString()))
  } catch {
    return null
  }
}
