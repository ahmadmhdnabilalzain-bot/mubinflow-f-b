import { nightlifeApi, paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText, useToast } from '@/shared/ui'
import { ReasonDialog } from './reason-dialog.tsx'

/** On the pay screen: what a table is still short of its minimum spend, to be charged or let go. */
export function TillMinimumPanel({ orderId }: { orderId: string }) {
  const t = useT('nightlife')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [letting, setLetting] = useState(false)
  const minimum = useApi(nightlifeApi.tillMinimum, {
    params: { id: orderId },
    live: ['nightlife', 'ordering'],
  })
  const settle = useAction(nightlifeApi.tillShortfall, {
    refreshes: [nightlifeApi.tillMinimum, paymentsApi.check],
    onDone: () => setLetting(false),
  })
  const short = minimum.data
  if (!short?.mustSettle) return null
  const act = (body: { action: 'charge' | 'waive'; reason?: string }) =>
    settle.mutate({ params: { id: orderId }, body }, { onError: (error) => toast('error', errorText(error)) })
  return (
    <div
      role="alert"
      className="mx-auto mb-3 grid w-full max-w-2xl gap-2 rounded-card border border-line bg-warn-soft p-3"
    >
      <p className="font-semibold text-warn">
        {t('minimum.short', {
          amount: format.money(short.remainingFils),
          minimum: format.money(short.minSpendFils),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" busy={settle.isPending} onClick={() => act({ action: 'charge' })}>
          {t('minimum.charge')}
        </Button>
        <Button size="lg" variant="secondary" disabled={settle.isPending} onClick={() => setLetting(true)}>
          {t('minimum.let_go')}
        </Button>
      </div>
      {letting && (
        <ReasonDialog
          title={t('minimum.let_go')}
          confirm={t('minimum.confirm')}
          busy={settle.isPending}
          onClose={() => setLetting(false)}
          onConfirm={(reason) => act({ action: 'waive', reason })}
        />
      )}
    </div>
  )
}
