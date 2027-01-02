import { identityApi, PERMISSIONS, type Permission } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, EmptyState, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'

/** What staff are waiting for a yes or no on, for a manager's own phone. */
export default function ApprovalsPage() {
  const t = useT('identity')
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const waiting = useApi(identityApi.waitingApprovals, { live: ['approvals'], every: 5_000 })
  const decide = useAction(identityApi.decideApproval, { refreshes: [identityApi.waitingApprovals] })
  const answer = (id: string, approve: boolean) =>
    decide.mutate({ params: { id }, body: { approve } }, { onError: (e) => toast('error', errorText(e)) })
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
                  <Card>
                    <p className="text-lg font-semibold">
                      {PERMISSIONS[row.permission as Permission]?.[lang] ?? row.permission}
                    </p>
                    <p className="text-ink-soft">
                      {[row.requestedName, row.what, format.time(row.askedAt)].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-xl font-semibold">
                      {[
                        row.figures.amountFils === undefined ? null : format.money(row.figures.amountFils),
                        row.figures.percentBp === undefined ? null : format.percent(row.figures.percentBp),
                        row.figures.reason,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="mt-3 flex gap-3">
                      <Button size="lg" onClick={() => answer(row.id, true)}>
                        {t('approvals.approve')}
                      </Button>
                      <Button size="lg" variant="secondary" onClick={() => answer(row.id, false)}>
                        {t('approvals.refuse')}
                      </Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}
