import { insightsApi } from '@mubinflow/contracts'
import { useEffect } from 'react'
import { useAction } from '@/shared/api'

const EVERY_MS = 5 * 60_000

/** A connected till or kitchen screen says it is on, so that a silent one can be noticed. */
export function Heartbeat() {
  const beat = useAction(insightsApi.heartbeat)
  const send = beat.mutate
  useEffect(() => {
    if (!localStorage.getItem('mf.device')) return
    send({})
    const timer = setInterval(() => send({}), EVERY_MS)
    return () => clearInterval(timer)
  }, [send])
  return null
}
