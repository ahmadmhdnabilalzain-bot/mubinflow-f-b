/**
 * The key of a sending whose answer has not come. Sent again with the same content, also after the page was loaded
 * anew, the server knows it and does it once. Kept for the tab only.
 */
import { newId } from '@mubinflow/core'

const stored = (name: string) => `mf.sending:${name}`

export function sendingKey(name: string, content: unknown): string {
  const said = JSON.stringify(content)
  const before = JSON.parse(sessionStorage.getItem(stored(name)) ?? 'null') as {
    said: string
    key: string
  } | null
  if (before?.said === said) return before.key
  const key = newId()
  sessionStorage.setItem(stored(name), JSON.stringify({ said, key }))
  return key
}

/** The answer came: the next sending is a new one, also with the same content. */
export const sendingDone = (name: string): void => sessionStorage.removeItem(stored(name))
