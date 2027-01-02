import { useT } from '@/shared/i18n'
import { useWaiting } from './use-waiting.ts'

/** How many tables wait for a waiter, beside the menu entry. */
export function CallsBadge() {
  const t = useT('ordering')
  const count = useWaiting().ids.length
  if (count === 0) return null
  return (
    <span className="ms-auto min-w-5 rounded-full bg-[#f0b429] px-1.5 text-center text-xs leading-5 font-semibold text-black num">
      {count}
      <span className="sr-only"> {t('nav.waiting', { count })}</span>
    </span>
  )
}
