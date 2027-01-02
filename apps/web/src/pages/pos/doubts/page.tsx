import { paymentsApi } from '@mubinflow/contracts'
import { AttemptCard } from '@/features/payments/attempt-card.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { EmptyState, LinkButton, QueryView } from '@/shared/ui'

export default function DoubtsPage() {
  const t = useT('payments')
  const doubts = useApi(paymentsApi.doubts, { live: ['payments'] })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('doubt.page')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-3">
          <QueryView query={doubts}>
            {(list) =>
              list.length === 0 ? (
                <EmptyState
                  title={t('doubt.none')}
                  body={t('doubt.none_hint')}
                  action={
                    <LinkButton to="/pos/till" size="lg">
                      {t('pay.back')}
                    </LinkButton>
                  }
                />
              ) : (
                list.map((attempt) => <AttemptCard key={attempt.id} attempt={attempt} connected={false} />)
              )
            }
          </QueryView>
        </div>
      </div>
    </div>
  )
}
