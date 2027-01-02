import { inboxApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { LIVE } from './common.tsx'

/** How many conversations have something unread, beside the menu entry. */
export function UnreadBadge() {
  const t = useT('inbox')
  const { can } = useSession()
  const unread = useApi(inboxApi.unread, { live: LIVE, enabled: can('inbox.view') })
  const count = unread.data?.count ?? 0
  if (count === 0) return null
  return (
    <span className="ms-auto min-w-5 rounded-full bg-[#f0b429] px-1.5 text-center text-xs leading-5 font-semibold text-black num">
      {count > 99 ? '99+' : count}
      <span className="sr-only"> {t('unread_label', { count })}</span>
    </span>
  )
}
