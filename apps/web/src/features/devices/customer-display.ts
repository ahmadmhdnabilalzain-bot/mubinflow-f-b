import { type DisplaySnapshot, devicesApi } from '@mubinflow/contracts'
import { useEffect } from 'react'
import { useSession } from '@/entities/session'
import { call } from '@/shared/api'

const WAIT_MS = 250

// The guest's screen is a courtesy: taking the order never waits for it or fails because of it.
const send = (till: string, body: DisplaySnapshot) =>
  void call(devicesApi.showOnDisplay, { params: { till }, body }).catch(() => undefined)

/** On a connected till, shows on its customer screen what is being rung up. Leaving the order clears the screen. */
export function useCustomerDisplay(snapshot: DisplaySnapshot): void {
  const device = useSession().me.device
  const till = device?.kind === 'till' ? device.id : null
  const text = JSON.stringify(snapshot)

  // Sends once the screen stops changing.
  useEffect(() => {
    if (!till) return
    const timer = setTimeout(() => send(till, JSON.parse(text)), WAIT_MS)
    return () => clearTimeout(timer)
  }, [till, text])

  useEffect(() => {
    if (!till) return
    return () => send(till, { mode: 'idle', lines: [], totalFils: 0 })
  }, [till])
}
