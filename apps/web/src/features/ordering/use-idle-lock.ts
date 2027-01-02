import { identityApi, orderingApi } from '@mubinflow/contracts'
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { signInPath, useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'

/** Somebody has to stand at these and read them without touching, so they stay signed in. */
const WATCHED = ['/pos/kitchen']

/** Signs the person out of a screen that staff share, once nobody has touched it for the time the venue set. */
export function useIdleLock(): void {
  const { me } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const settings = useApi(orderingApi.settings)
  const logout = useAction(identityApi.logout, { onDone: () => navigate(signInPath()) })
  const shared = me.device !== null && me.device.kind !== 'kitchen' && !WATCHED.includes(pathname)
  const minutes = shared ? (settings.data?.lockAfterMinutes ?? 0) : 0
  // Kept aside so that a new render does not start the wait again.
  const out = useRef(logout.mutate)
  out.current = logout.mutate
  useEffect(() => {
    if (minutes === 0) return
    let timer = 0
    const restart = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => out.current({}), minutes * 60_000)
    }
    const touches = ['pointerdown', 'keydown'] as const
    for (const name of touches) window.addEventListener(name, restart, true)
    restart()
    return () => {
      window.clearTimeout(timer)
      for (const name of touches) window.removeEventListener(name, restart, true)
    }
  }, [minutes])
}
