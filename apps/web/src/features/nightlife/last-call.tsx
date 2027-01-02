import { nightlifeApi } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** From last orders to closing: how long is left, and which tables are still to be told. */
export function LastCall() {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  // The minutes pass without anything changing on the server.
  const board = useApi(nightlifeApi.lastCall, { live: ['nightlife', 'ordering'], every: 30_000 })
  const told = useAction(nightlifeApi.lastCallTold, { refreshes: [nightlifeApi.lastCall] })
  const now = board.data
  if (!now || now.state === 'serving') return null
  if (now.state === 'closed') {
    return (
      <p
        role="status"
        className="mb-3 rounded-card border border-line bg-warn-soft p-3 font-semibold text-warn"
      >
        {t('last_call.closed')}
      </p>
    )
  }
  const left = now.bills.filter((b) => b.toldBy === null)
  return (
    <section
      aria-label={t('last_call.title')}
      className="mb-3 grid gap-2 rounded-card border border-line bg-warn-soft p-3"
    >
      <h2 className="font-semibold text-warn">
        {t('last_call.left', { count: now.minutesLeft, time: now.closesAt })}
      </h2>
      {left.length === 0 ? (
        <p>{t('last_call.all_told')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {left.map((b) => (
            <li key={b.orderId}>
              <Button
                size="lg"
                variant="secondary"
                icon={<Check className="size-5" aria-hidden />}
                onClick={() =>
                  told.mutate({ params: { id: b.orderId } }, { onError: (e) => toast('error', errorText(e)) })
                }
              >
                {t('last_call.told', { where: b.where })}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
