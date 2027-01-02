import { guestsApi, paymentsApi } from '@mubinflow/contracts'
import { useParams, useSearchParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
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
            <p>
              {s.unpaid
                ? t('meal.status_unpaid')
                : t(`meal.status_${s.status}`, { date: format.date(s.periodEnd) })}
            </p>
            <PayNextMonth token={token} />
            {s.status !== 'ended' && <AddToWallet links={wallet.data} file="pass" />}
            {s.status === 'active' && (
              <Button size="lg" variant="secondary" busy={change.isPending} onClick={() => act('pause')}>
                {t('meal.pause')}
              </Button>
            )}
            {s.status === 'paused' && !s.unpaid && (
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

/** The next month, paid from the guest's own phone when it is due. */
function PayNextMonth({ token }: { token: string }) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const { lang } = useI18n()
  const payment = useSearchParams()[0].get('payment') ?? undefined
  const due = useApi(paymentsApi.publicPlanDue, {
    params: { token },
    query: payment ? { payment } : {},
    ...(payment ? { every: 3_000 } : {}),
  })
  const pay = useAction(paymentsApi.publicPlanPay)
  const s = due.data
  if (!s) return null
  return (
    <>
      {s.confirming && <p role="status">{t('meal.confirming')}</p>}
      {s.returned && <p role="status">{t('meal.paid_twice')}</p>}
      {s.due && s.online && !s.confirming && (
        <Button
          size="lg"
          busy={pay.isPending}
          onClick={() =>
            pay.mutate(
              { params: { token }, body: { language: lang } },
              { onSuccess: (r) => window.location.assign(r.payUrl) },
            )
          }
        >
          {t('meal.pay_next', { amount: format.money(s.priceFils) })}
        </Button>
      )}
      {pay.error && (
        <p className="text-danger" role="alert">
          {errorText(pay.error)}
        </p>
      )}
    </>
  )
}
