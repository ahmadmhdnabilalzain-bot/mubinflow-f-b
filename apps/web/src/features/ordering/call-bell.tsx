import { guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { Bell } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { chime } from './chime.ts'

/**
 * Calls and orders from tables, and guest orders waiting to be accepted, on every till screen, with a sound for a new one:
 * the waiter holding the handheld may be on any of them.
 */
export function CallBell() {
  const t = useT('ordering')
  const desk = useApi(guestOrderingApi.desk, { live: ['ordering'], every: 30_000 })
  const board = useApi(orderingApi.board, { live: ['ordering'] })
  const waiting = [
    // A second round moves its line to now, and rings again.
    ...(desk.data?.calls.map((c) => `${c.id}@${c.at}`) ?? []),
    ...(board.data?.orders.filter((o) => o.pending > 0).map((o) => `${o.id}:${o.pending}`) ?? []),
  ]
  const seen = useRef<Set<string> | null>(null)
  const key = waiting.join()
  const loaded = Boolean(desk.data && board.data)
  useEffect(() => {
    if (!loaded) return
    const now = key ? key.split(',') : []
    // Browsers play sound only after a tap, which a screen in use has had.
    if (seen.current && now.some((id) => !seen.current?.has(id))) chime()
    seen.current = new Set(now)
  }, [key, loaded])
  if (waiting.length === 0) return null
  return (
    <Link
      to="/pos"
      aria-label={t('nav.waiting', { count: waiting.length })}
      className="flex min-h-14 min-w-14 items-center justify-center gap-1 rounded-control border-2 border-warn bg-warn-soft px-3 font-semibold num"
    >
      <Bell className="size-6" aria-hidden />
      {waiting.length}
    </Link>
  )
}
