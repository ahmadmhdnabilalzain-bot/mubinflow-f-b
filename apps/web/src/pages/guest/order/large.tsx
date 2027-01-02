import { useState } from 'react'
import { useText } from './text.ts'
import { Button } from './ui.tsx'

const KEY = 'mf.guest.large'

const kept = () => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}
const apply = (on: boolean) => {
  document.documentElement.toggleAttribute('data-large', on)
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // Refused storage: it holds while the page is open.
  }
}
let shown: (on: boolean) => void = () => undefined

/** A kiosk starts over for the next person with ordinary letters. */
export const largeAgain = () => {
  apply(false)
  shown(false)
}

/** Large letters, for older guests and anybody who left their glasses. Everything grows, and stays so on this phone. */
export function Large() {
  const x = useText()
  const [on, setOn] = useState(() => {
    const was = kept()
    if (was) apply(true)
    return was
  })
  shown = setOn
  return (
    <Button
      look="quiet"
      aria-pressed={on}
      onClick={() => {
        apply(!on)
        setOn(!on)
      }}
    >
      {x.t(on ? 'large.off' : 'large.on')}
    </Button>
  )
}
