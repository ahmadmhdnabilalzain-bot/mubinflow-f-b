import { useCallback, useEffect, useRef, useState } from 'react'

/** Web NFC, on Android Chrome over https. Elsewhere a card reader that types like a keyboard does the same. */
interface NfcReader {
  scan: (options?: { signal?: AbortSignal }) => Promise<void>
  onreading: ((event: { serialNumber: string }) => void) | null
}
const NfcReaderClass = (window as unknown as { NDEFReader?: new () => NfcReader }).NDEFReader

/** Reading a card by holding it to the tablet. `start` asks the browser's permission, so it needs a tap. */
export function useNfcCard(onCard: (code: string) => void) {
  const handler = useRef(onCard)
  handler.current = onCard
  const stop = useRef<AbortController | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [refused, setRefused] = useState(false)
  useEffect(() => () => stop.current?.abort(), [])
  const start = useCallback(async () => {
    if (!NfcReaderClass) return
    stop.current?.abort()
    stop.current = new AbortController()
    setRefused(false)
    try {
      const reader = new NfcReaderClass()
      reader.onreading = (event) => handler.current(event.serialNumber)
      await reader.scan({ signal: stop.current.signal })
      setWaiting(true)
    } catch {
      setRefused(true)
    }
  }, [])
  return { supported: NfcReaderClass !== undefined, waiting, refused, start }
}
