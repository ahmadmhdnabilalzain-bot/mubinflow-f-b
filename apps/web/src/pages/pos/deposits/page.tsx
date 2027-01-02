import { type Deposit, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { openCashDrawer } from '@/features/payments/printing.ts'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  MoneyField,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [paymentsApi.deposits, paymentsApi.till]
const METHODS = ['cash', 'card', 'bank_transfer'] as const

/** Money taken before a visit, waiting to be used on a bill. */
export default function DepositsPage() {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const onError = (e: unknown) => toast('error', errorText(e))
  const deposits = useApi(paymentsApi.deposits, { live: ['payments'] })
  // Opened from a booking: the deposit is attached to it, so the bill of that party finds it.
  const [query, setQuery] = useSearchParams()
  const reservationId = query.get('reservation')
  const [name, setName] = useState(query.get('name') ?? '')
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash')
  const [paymentId, setPaymentId] = useState(newId)
  const [back, setBack] = useState<Deposit | null>(null)
  const take = useAction(paymentsApi.takeDeposit, {
    refreshes: REFRESH,
    onDone: () => {
      if (method === 'cash') openCashDrawer()
      setName('')
      setAmount(null)
      setPaymentId(newId())
      setQuery({})
      toast('done', t('deposit.taken'))
    },
  })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('till.deposits')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-4">
          <form
            className="grid gap-3 rounded-card border border-line bg-surface p-4"
            onSubmit={(event) => {
              event.preventDefault()
              take.mutate(
                {
                  body: {
                    paymentId,
                    method,
                    amountFils: amount ?? 0,
                    detail: name.trim(),
                    reservationId,
                  },
                },
                { onError },
              )
            }}
          >
            <h2 className="text-lg font-semibold">{t('deposit.take')}</h2>
            <TextField label={t('deposit.for')} value={name} onChange={(e) => setName(e.target.value)} />
            <MoneyField label={t('drawer.amount')} value={amount} onChange={setAmount} />
            <SelectField
              label={t('deposit.method')}
              value={method}
              onChange={(e) => setMethod(e.target.value as (typeof METHODS)[number])}
              options={METHODS.map((m) => ({ value: m, label: t(`method.${m}`) }))}
            />
            <Button
              type="submit"
              size="lg"
              busy={take.isPending}
              disabled={name.trim().length < 2 || !amount}
            >
              {t('deposit.take')}
            </Button>
          </form>
          <QueryView query={deposits}>
            {(list) =>
              list.length === 0 ? (
                <EmptyState title={t('deposit.none')} body={t('deposit.none_hint')} />
              ) : (
                <ul className="grid gap-2">
                  {list.map((deposit) => (
                    <li
                      key={deposit.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface p-3"
                    >
                      <div>
                        <p className="font-semibold">
                          {deposit.detail ?? t('pay.deposit_of_booking')} ·{' '}
                          <span className="num">{format.money(deposit.leftFils)}</span>
                        </p>
                        <p className="text-sm text-ink-soft">
                          {format.dateTime(deposit.takenAt)} · {t(`method.${deposit.method}`)}
                        </p>
                      </div>
                      <Button size="lg" variant="secondary" onClick={() => setBack(deposit)}>
                        {t('deposit.give_back')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </div>
      {back && <Return deposit={back} onClose={() => setBack(null)} />}
    </div>
  )
}

function Return({ deposit, onClose }: { deposit: Deposit; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [reason, setReason] = useState('')
  const [refundId] = useState(newId)
  const [terminal, setTerminal] = useState(false)
  const back = useAction(paymentsApi.refundDeposit, {
    refreshes: REFRESH,
    onDone: () => {
      if (deposit.method === 'cash') openCashDrawer()
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('deposit.give_back')}
      footer={
        <Button
          size="lg"
          variant="danger"
          busy={back.isPending}
          disabled={reason.trim().length < 2}
          onClick={() =>
            back.mutate(
              {
                params: { id: deposit.id },
                body: { refundId, reason: reason.trim(), cardDone: terminal },
              },
              {
                onError: (error) => {
                  if (error.code === 'give_back_on_terminal') setTerminal(true)
                  toast('error', errorText(error))
                },
              },
            )
          }
        >
          {terminal
            ? t('refund.terminal_done')
            : t('refund.give', { amount: format.money(deposit.leftFils) })}
        </Button>
      }
    >
      <TextField label={t('refund.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  )
}
