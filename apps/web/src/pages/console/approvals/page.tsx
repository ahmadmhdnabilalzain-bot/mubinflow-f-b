import { identityApi, PERMISSIONS, type Permission } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, Card, EmptyState, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'

/** What colleagues wait for this person to allow, on the manager's own phone. */
export default function ApprovalsPage() {
  const t = useT('identity')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const waiting = useApi(identityApi.approvalRequests, { live: ['approvals'], every: 10_000 })
  const answer = useAction(identityApi.answerApproval, { refreshes: [identityApi.approvalRequests] })
  const say = (id: string, yes: boolean) =>
    answer.mutate({ params: { id }, body: { yes } }, { onError: (e) => toast('error', errorText(e)) })
  return (
    <>
      <PageHeader title={t('approvals.title')} />
      <QueryView query={waiting}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('approvals.none')} />
          ) : (
            <ul className="mx-auto grid max-w-xl gap-3">
              {list.map((request) => (
                <li key={request.id}>
                  <Card>
                    <div className="grid gap-3">
                      <p className="text-lg font-semibold">
                        {t('approvals.asks', {
                          name: request.requestedBy,
                          what: PERMISSIONS[request.permission as Permission]?.[lang] ?? request.permission,
                        })}
                      </p>
                      <div className="flex gap-2">
                        <Button size="lg" className="flex-1" onClick={() => say(request.id, true)}>
                          {t('approvals.yes')}
                        </Button>
                        <Button
                          size="lg"
                          variant="secondary"
                          className="flex-1"
                          onClick={() => say(request.id, false)}
                        >
                          {t('approvals.no')}
                        </Button>
                      </div>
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
