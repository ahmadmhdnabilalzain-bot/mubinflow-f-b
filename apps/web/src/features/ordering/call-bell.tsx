import { Bell } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useT } from '@/shared/i18n'
import { Arrivals } from './arrivals.tsx'
import { chime } from './chime.ts'
import { soundOn } from './sound.ts'
import { useWaiting } from './use-waiting.ts'

/**
 * Calls from tables and what guests ordered from their phones, on every till screen, with a sound for a new one:
 * the waiter holding the handheld may be on any of them.
 */
export function CallBell() {
  const t = useT('ordering')
  const { ids: waiting, loaded } = useWaiting()
  const seen = useRef<Set<string> | null>(null)
  const key = waiting.join()
  useEffect(() => {
    if (!loaded) return
    const now = key ? key.split(',') : []
    // Browsers play sound only after a tap, which a screen in use has had.
    if (seen.current && now.some((id) => !seen.current?.has(id)) && soundOn()) chime()
    seen.current = new Set(now)
  }, [key, loaded])
  // The region stays, also with nothing waiting, or a screen reader misses the first one.
  const said = (
    <Arrivals
      items={loaded ? waiting.map((id) => ({ id, name: '' })) : undefined}
      say={() => t('arrivals.call')}
    />
  )
  if (waiting.length === 0) return said
  return (
    <>
      {said}
      <Link
        to="/pos"
        aria-label={t('nav.waiting', { count: waiting.length })}
        className="flex min-h-14 min-w-14 items-center justify-center gap-1 rounded-control border-2 border-warn bg-warn-soft px-3 font-semibold num"
      >
        <Bell className="size-6" aria-hidden />
        {waiting.length}
      </Link>
    </>
  )
}
