import { type CardTip, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, MoneyField, useErrorText, useToast } from '@/shared/ui'

/** Today's card slips: what the guest wrote as a tip is keyed in here. */
export function CardTips() {
  const t = useT('payments')
  const format = useFormat()
  const list = useApi(paymentsApi.cardTips, { live: ['payments'] })
  const [adding, setAdding] = useState<CardTip | null>(null)
  if (!list.data?.length) return null
  return (
    <section
      aria-label={t('tips.title')}
      className="grid gap-2 rounded-card border border-line bg-surface p-4"
    >
      <h2 className="text-lg font-semibold">{t('tips.title')}</h2>
      <p className="text-ink-soft">{t('tips.intro')}</p>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {list.data.map((slip) => (
          <li key={slip.paymentId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="num">
              {format.time(slip.takenAt)} · {format.money(slip.amountFils)}
              {slip.invoiceNumber && ` · ${slip.invoiceNumber}`}
              {slip.tipFils > 0 && ` · ${t('tips.so_far', { amount: format.money(slip.tipFils) })}`}
            </span>
            <Button size="lg" variant="secondary" onClick={() => setAdding(slip)}>
              {t('tips.add')}
            </Button>
          </li>
        ))}
      </ul>
      {adding && <AddTip slip={adding} onClose={() => setAdding(null)} />}
    </section>
  )
}

function AddTip({ slip, onClose }: { slip: CardTip; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  // One number for this slip and this opening, so that a second tap adds nothing.
  const [adjustId] = useState(newId)
  const [tipFils, setTip] = useState<number | null>(null)
  const add = useAction(paymentsApi.addCardTip, { refreshes: [paymentsApi.cardTips, paymentsApi.till] })
  return (
    <Dialog open onClose={onClose} title={`${t('tips.add')} · ${format.money(slip.amountFils)}`}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!tipFils) return
          add.mutate(
            { params: { id: slip.paymentId }, body: { adjustId, tipFils } },
            {
              onSuccess: () => {
                toast('done', t('tips.added'))
                onClose()
              },
              onError: (error) => toast('error', errorText(error)),
            },
          )
        }}
      >
        <MoneyField label={t('tips.amount')} value={tipFils} onChange={setTip} autoFocus />
        <Button size="lg" type="submit" busy={add.isPending} disabled={!tipFils}>
          {t('tips.add')}
        </Button>
      </form>
    </Dialog>
  )
}
