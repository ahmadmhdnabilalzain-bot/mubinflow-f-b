import { useEffect, useState } from 'react'

/**
 * Just after an answer the screen has redrawn under the thumb: the second half of a double press would be a new
 * action. Buttons stay still for a moment.
 */
export function useSettled(ms = 800): [boolean, () => void] {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setHeld(false), ms)
    return () => clearTimeout(timer)
  }, [held, ms])
  return [held, () => setHeld(true)]
}
