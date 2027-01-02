import { identityApi } from '@mubinflow/contracts'
import { Link, useLocation } from 'react-router'
import { ApprovalCard } from '@/features/identity/approval-card.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'

/**
 * Whoever can say yes sees the question on whatever page they are, without looking for it: a manager walks the
 * floor with a phone. The oldest first; the others are on their page.
 */
export function ApprovalsWaiting() {
  const t = useT('identity')
  const { pathname } = useLocation()
  const waiting = useApi(identityApi.waitingApprovals, { live: ['approvals'], every: 10_000 })
  const [first, ...rest] = waiting.data ?? []
  if (!first || pathname === '/approvals') return null
  return (
    <section
      aria-label={t('approvals.waiting')}
      className="fixed inset-x-2 bottom-2 z-40 mx-auto grid max-w-md gap-1 shadow-lg print:hidden"
    >
      <ApprovalCard row={first} />
      {rest.length > 0 && (
        <Link to="/approvals" className="rounded-control bg-surface p-2 text-center font-semibold underline">
          {t('approvals.more', { n: rest.length })}
        </Link>
      )}
    </section>
  )
}
