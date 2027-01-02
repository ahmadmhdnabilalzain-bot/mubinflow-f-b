import { guestsApi } from '@mubinflow/contracts'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { AddToWallet, Button, QueryView, useErrorText } from '@/shared/ui'

/** The guest's own link: what is left this month, and the ways to pause or end it. */
export default function MealPlanPage() {
  const t = useT('guests')
  const format = useFormat()
  const name = useLocalName()
  const errorText = useErrorText('guests')
  const { token = '' } = useParams()
  const mine = useApi(guestsApi.mySubscription, { params: { token } })
  const wallet = useApi(guestsApi.myPlanWallet, {
    params: { token },
    enabled: Boolean(mine.data) && mine.data?.status !== 'ended',
  })
  const change = useAction(guestsApi.changeSubscription, { onDone: () => mine.refetch() })
  const act = (action: 'pause' | 'resume' | 'end') => change.mutate({ params: { token }, body: { action } })
  return (
    <GuestPage>
      <QueryView query={mine}>
        {(s) => (
          <div className="grid gap-3 text-center">
            <p className="text-ink-soft">{s.venue}</p>
            <h1 className="text-2xl font-semibold">{name({ name: s.plan, nameAr: s.planAr })}</h1>
            <p>{s.name}</p>
            <p className="text-lg font-semibold">{t('meal.uses_left', { count: s.usesLeft })}</p>
            <p>{t(`meal.status_${s.status}`, { date: format.date(s.periodEnd) })}</p>
            {s.status !== 'ended' && <AddToWallet links={wallet.data} file="pass" />}
            {s.status === 'active' && (
              <Button size="lg" variant="secondary" busy={change.isPending} onClick={() => act('pause')}>
                {t('meal.pause')}
              </Button>
            )}
            {s.status === 'paused' && (
              <Button size="lg" busy={change.isPending} onClick={() => act('resume')}>
                {t('meal.resume')}
              </Button>
            )}
            {s.status !== 'ended' && (
              <Button size="lg" variant="quiet" busy={change.isPending} onClick={() => act('end')}>
                {t('meal.end')}
              </Button>
            )}
            {change.error && (
              <p className="text-danger" role="alert">
                {errorText(change.error)}
              </p>
            )}
          </div>
        )}
      </QueryView>
    </GuestPage>
  )
}
