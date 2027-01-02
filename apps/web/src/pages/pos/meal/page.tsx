import { canteenApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, LinkButton, QueryView, TextField, useErrorText, useToast } from '@/shared/ui'

export default function MealPage() {
  const { id = '' } = useParams()
  const t = useT('segments')
  const format = useFormat()
  const navigate = useNavigate()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const [search, setSearch] = useState('')
  const [paymentId, setPaymentId] = useState(newId)
  const check = useApi(paymentsApi.check, { params: { id }, live: ['payments', 'ordering'] })
  const accounts = useApi(canteenApi.accounts, { query: { search }, live: ['segments'], keepPrevious: true })
  const pay = useAction(canteenApi.payMeal, {
    refreshes: [paymentsApi.check, canteenApi.accounts],
    onDone: (r) => {
      setPaymentId(newId())
      toast('done', t('meal.taken', { amount: format.money(r.usedFils) }))
    },
  })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('meal.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-lg gap-4">
          <QueryView query={check}>
            {(c) =>
              c.status === 'paid' ? (
                <div className="grid gap-4 py-8 text-center" role="status">
                  <p className="text-2xl font-semibold">{t('room.paid')}</p>
                  <LinkButton to="/pos/counter" size="lg">
                    {t('meal.next')}
                  </LinkButton>
                </div>
              ) : (
                <>
                  <p className="text-center text-4xl font-bold">
                    <span className="block text-base font-medium text-ink-soft">{t('room.to_pay')}</span>
                    <span className="num">{format.money(c.openFils)}</span>
                  </p>
                  <TextField
                    label={t('meal.find')}
                    className="[&_input]:h-14 [&_input]:text-xl"
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <ul className="grid gap-2">
                    {accounts.data
                      ?.filter((a) => a.active)
                      .slice(0, 12)
                      .map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            disabled={pay.isPending}
                            onClick={() =>
                              pay.mutate(
                                { params: { id }, body: { paymentId, accountId: a.id } },
                                { onError: (e) => toast('error', errorText(e)) },
                              )
                            }
                            className="flex min-h-16 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-start hover:bg-sunken"
                          >
                            <span className="text-lg font-semibold">
                              {a.name} <span className="font-normal text-ink-soft">{a.code}</span>
                            </span>
                            <span className="text-end">
                              {a.kind === 'prepaid'
                                ? t('canteen.has', { amount: format.money(a.balanceFils) })
                                : a.payer}
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                  <Button size="lg" variant="quiet" onClick={() => navigate(`/pos/pay/${id}`)}>
                    {t('room.other_way')}
                  </Button>
                </>
              )
            }
          </QueryView>
        </div>
      </div>
    </div>
  )
}
