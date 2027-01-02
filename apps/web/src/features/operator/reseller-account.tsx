import { resellerApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useOperator } from '@/entities/operator'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, QueryView, TextField, useErrorText } from '@/shared/ui'

/** What a reseller owes the seller. The seller agrees the share, invoices and notes the payment; the reseller reads. */
export function ResellerAccount({ id }: { id: string }) {
  const t = useT('operator')
  const format = useFormat()
  const errorText = useErrorText('operator')
  const { isSeller } = useOperator()
  const query = useApi(resellerApi.resellerStatement, { params: { id } })
  const refreshes = [resellerApi.resellerStatement]
  const [share, setShare] = useState<string | null>(null)
  const save = useAction(resellerApi.setResellerShare, { refreshes })
  const bill = useAction(resellerApi.billReseller, { refreshes })
  const pay = useAction(resellerApi.recordResellerPayment, { refreshes })
  const error = save.error ?? bill.error ?? pay.error
  return (
    <QueryView query={query}>
      {(data) => {
        const typed = share ?? (data.sharePercent === null ? '' : String(data.sharePercent))
        return (
          <div className="grid gap-3">
            {isSeller ? (
              <div className="flex flex-wrap items-end gap-2">
                <TextField
                  label={t('share.percent')}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={typed}
                  onChange={(e) => setShare(e.target.value)}
                />
                <Button
                  variant="secondary"
                  busy={save.isPending}
                  onClick={() =>
                    save.mutate({
                      params: { id },
                      body: { sharePercent: typed === '' ? null : Number(typed) },
                    })
                  }
                >
                  {t('share.save')}
                </Button>
              </div>
            ) : null}
            {data.sharePercent === null && <p className="text-ink-soft">{t('share.none')}</p>}
            <p className="flex justify-between gap-3 font-semibold">
              <span>{t('share.unbilled')}</span>
              <span className="num">{format.money(data.unbilledFils)}</span>
            </p>
            {isSeller && data.unbilledFils > 0 && (
              <Button busy={bill.isPending} onClick={() => bill.mutate({ params: { id } })}>
                {t('share.bill')}
              </Button>
            )}
            {data.invoices.length === 0 && <p className="text-ink-soft">{t('share.no_invoices')}</p>}
            <ul className="divide-y divide-line">
              {data.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <bdi dir="ltr">{i.number}</bdi>{' '}
                    <span className="text-sm text-ink-soft">
                      {i.paidOn
                        ? t('share.paid_on', { date: format.date(i.paidOn) })
                        : t('share.due', { date: format.date(i.dueOn) })}
                    </span>
                  </span>
                  <span className="num">{format.money(i.totalFils)}</span>
                  {isSeller && !i.paidOn && (
                    <Button
                      size="sm"
                      variant="secondary"
                      busy={pay.isPending}
                      onClick={() =>
                        pay.mutate({
                          params: { id: i.id },
                          body: { method: 'bank_transfer', paidOn: localDate(new Date()) },
                        })
                      }
                    >
                      {t('share.paid')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {error && (
              <p role="alert" className="text-danger">
                {errorText(error)}
              </p>
            )}
          </div>
        )
      }}
    </QueryView>
  )
}
