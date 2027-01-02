import { identityApi } from '@mubinflow/contracts'
import { ApprovalCard } from '@/features/identity/approval-card.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { EmptyState, PageHeader, QueryView } from '@/shared/ui'

/** What staff are waiting for a yes or no on, for a manager's own phone. */
export default function ApprovalsPage() {
  const t = useT('identity')
  const waiting = useApi(identityApi.waitingApprovals, { live: ['approvals'], every: 5_000 })
  return (
    <>
      <PageHeader title={t('approvals.title')} intro={t('approvals.intro')} />
      <QueryView query={waiting}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('approvals.none')} body={t('approvals.none_body')} />
          ) : (
            <ul className="grid gap-3 lg:max-w-2xl">
              {rows.map((row) => (
                <li key={row.id}>
                  <ApprovalCard row={row} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}
