import { useCallback, useSyncExternalStore } from 'react'
import { useSession } from '@/entities/session'
import type { GuideRole } from './steps.ts'

export interface Progress {
  role: GuideRole
  step: number
}

const CHANGED = 'mf.guide.changed'
const keyOf = (userId: string) => `mf.guide.${userId}`

const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGED, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** Where this person is in their guide, kept on this device so that it stays open from page to page. */
export function useGuideProgress(): [Progress | null, (next: Progress | null) => void] {
  const { me } = useSession()
  const key = keyOf(me.user.id)
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key))
  const set = useCallback(
    (next: Progress | null) => {
      if (next) localStorage.setItem(key, JSON.stringify(next))
      else localStorage.removeItem(key)
      window.dispatchEvent(new Event(CHANGED))
    },
    [key],
  )
  return [raw ? (JSON.parse(raw) as Progress) : null, set]
}
