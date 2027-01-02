import { paymentsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { CodeDialog } from '@/features/payments/code.tsx'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, TextField, useErrorText, useToast } from '@/shared/ui'

/** A buyer lost a code: found by their phone, and shown again once a manager agrees. */
export function LostCode() {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const find = useAction(paymentsApi.findValueSales)
  const show = useAction(paymentsApi.showCode)
  const onError = (e: unknown) => toast('error', errorText(e))
  const search = (event: FormEvent) => {
    event.preventDefault()
    find.mutate({ body: { phone } }, { onError })
  }
  return (
    <section className="grid gap-3 rounded-card border border-line bg-surface p-4">
      <h2 className="text-lg font-semibold">{t('lost.title')}</h2>
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <TextField
          label={t('lost.phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value)
            find.reset()
          }}
        />
        <Button size="lg" type="submit" busy={find.isPending} disabled={phone.trim().length < 6}>
          {t('lost.find')}
        </Button>
      </form>
      {find.data?.length === 0 && <p role="status">{t('lost.none')}</p>}
      {find.data && find.data.length > 0 && (
        <ul className="grid gap-2" aria-label={t('lost.title')}>
          {find.data.map((sale) => (
            <li
              key={sale.paymentId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line p-3"
            >
              <span>
                {t(`cards.kind.${sale.kind}`)} <bdi dir="ltr">…{sale.codeEnd}</bdi> ·{' '}
                {format.date(sale.takenAt)} · {t('cards.left', { amount: format.money(sale.leftFils) })}
              </span>
              {sale.leftFils > 0 && (
                <Button
                  size="lg"
                  variant="secondary"
                  busy={show.isPending}
                  onClick={() =>
                    show.mutate(
                      { params: { id: sale.paymentId }, body: { phone } },
                      { onSuccess: (r) => setCode(r.code), onError },
                    )
                  }
                >
                  {t('lost.show')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <CodeDialog code={code} onClose={() => setCode(null)} />
    </section>
  )
}
