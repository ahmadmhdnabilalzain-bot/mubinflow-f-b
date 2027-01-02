import { useEffect, useState } from 'react'

/**
 * False for a moment where `wait` is true. For a button that appears where another was just pressed: the second
 * tap of a finger must not press it too.
 */
export function useArmed(wait: boolean, ms = 700): boolean {
  const [armed, setArmed] = useState(!wait)
  useEffect(() => {
    if (armed) return
    const timer = setTimeout(() => setArmed(true), ms)
    return () => clearTimeout(timer)
  }, [armed, ms])
  return armed
}
