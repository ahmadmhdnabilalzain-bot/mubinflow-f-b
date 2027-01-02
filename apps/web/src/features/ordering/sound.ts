import { useState } from 'react'
import { chime } from './chime.ts'

/** Whether this device rings for tables and guests. Each screen keeps its own choice. */
const KEY = 'mf.quiet'

export const soundOn = (): boolean => localStorage.getItem(KEY) !== '1'

export function useSoundSwitch() {
  const [on, setOn] = useState(soundOn)
  const toggle = () => {
    if (on) localStorage.setItem(KEY, '1')
    else {
      localStorage.removeItem(KEY)
      // Heard at once, and the tap lets the browser play the next ones.
      chime()
    }
    setOn(!on)
  }
  return { on, toggle }
}
