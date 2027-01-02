import { useEffect, useRef } from 'react'

/** A barcode scanner types like a keyboard, far faster than a person, and ends with Enter. */
const GAP_MS = 60

/**
 * Calls back with each code scanned while no field is being typed into. A field marked `data-scans`, such as the
 * dish search, lets scans through: the Enter of a scanned code is then already spent when the field hears it.
 */
export function useScanner(onCode: (code: string) => void): void {
  const handler = useRef(onCode)
  handler.current = onCode
  useEffect(() => {
    let typed = ''
    let last = 0
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      const field = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && target.dataset.scans === undefined
      if (field || event.ctrlKey || event.metaKey) return
      if (event.timeStamp - last > GAP_MS) typed = ''
      last = event.timeStamp
      if (event.key === 'Enter') {
        if (typed.length >= 4) {
          // Not also a press of whatever button has the focus.
          event.preventDefault()
          handler.current(typed)
        }
        typed = ''
      } else if (/^[0-9A-Za-z-]$/.test(event.key)) typed += event.key
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
}
