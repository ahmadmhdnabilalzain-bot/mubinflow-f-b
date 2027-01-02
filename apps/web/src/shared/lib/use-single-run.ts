import { useRef, useState } from 'react'

/**
 * One run at a time, from the very first press: `busy` for the buttons, and a lock that does not wait for the
 * screen to be drawn. For work of several calls, where each call alone is guarded but the chain is not.
 */
export function useSingleRun() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<void>): Promise<void> => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return [busy, run] as const
}
