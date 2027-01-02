/**
 * Keys of sendings, so that a server does them once.
 *
 * `useSending` is for staff screens: the key lives as long as the form is open. Closed, reloaded or opened anew it is
 * another filling-in, and the server asks when it finds an equal record this device never heard about.
 *
 * `sendingKey` is for the pages of guests, where a repeat only leads to the same unpaid order again: it is also kept
 * over a reload of the tab.
 */
import { newId } from '@mubinflow/core'
import { useMemo, useRef } from 'react'

const stored = (name: string) => `mf.sending:${name}`
const SEEN = 'mf.seen'

/** Keys whose answers arrived on this device, newest last. */
export const seenKeys = (): string[] => JSON.parse(localStorage.getItem(SEEN) ?? '[]')

export const markSeen = (key: string): void =>
  localStorage.setItem(SEEN, JSON.stringify([...seenKeys().filter((k) => k !== key), key].slice(-50)))

export function useSending() {
  const held = useRef<{ said: string; key: string } | null>(null)
  return useMemo(
    () => ({
      /** The same content sent again from this form has the same key, changed content a new one. */
      key(content: unknown): string {
        const said = JSON.stringify(content)
        if (held.current?.said !== said) held.current = { said, key: newId() }
        return held.current.key
      },
      /**
       * One key for the form, also when it was changed meanwhile: the server then answers with what it saved the
       * first time, and `changed` says that this is not what is on the screen now.
       */
      form(content: unknown): { key: string; changed: boolean } {
        const said = JSON.stringify(content)
        held.current ??= { said, key: newId() }
        return { key: held.current.key, changed: held.current.said !== said }
      },
      /** The answer came: remembered, and the next sending is a new one. */
      answered(): void {
        if (held.current) markSeen(held.current.key)
        held.current = null
      },
      /** The form was put away without an answer. */
      done(): void {
        held.current = null
      },
    }),
    [],
  )
}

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

/**
 * For buttons where each tap counts, such as a drink: the key is kept only when no answer came, and the next tap of
 * the same takes it.
 */
export function keepUnanswered(name: string, key: string): void {
  sessionStorage.setItem(stored(name), JSON.stringify({ said: 'null', key }))
}

export function takeUnanswered(name: string): string | null {
  const before = JSON.parse(sessionStorage.getItem(stored(name)) ?? 'null') as { key: string } | null
  sessionStorage.removeItem(stored(name))
  return before?.key ?? null
}
