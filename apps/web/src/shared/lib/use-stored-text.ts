import { useState } from 'react'

/** A piece of text kept on this device until it is emptied, also over leaving the screen and reloading. */
export function useStoredText(key: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? '')
  const set = (next: string) => {
    setValue(next)
    if (next) localStorage.setItem(key, next)
    else localStorage.removeItem(key)
  }
  return [value, set]
}
