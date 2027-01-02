import { useEffect, useRef } from 'react'

/**
 * Whatever is typed on the screen goes into one field, wherever the focus was: a cashier need not aim first, and a
 * scanner's digits are not lost. Not while another field or a dialog is being typed in.
 */
export function useTypingGoesTo<T extends HTMLElement>() {
  const field = useRef<T>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.metaKey || event.altKey)
        return
      const at = document.activeElement
      if (at instanceof HTMLElement && at.matches('input, textarea, select, [contenteditable]')) return
      if (document.querySelector('[role="dialog"]')) return
      // Focused before the key lands, so that this first character is in the field too.
      field.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return field
}
