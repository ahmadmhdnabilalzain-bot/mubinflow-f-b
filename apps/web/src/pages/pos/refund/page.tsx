import { paymentsApi, type RefundView } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { Code } from '@/features/payments/code.tsx'
import { OwedRefunds } from '@/features/payments/owed-refunds.tsx'
import { ReopenBill } from '@/features/payments/reopen.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { ToHand } from '@/features/payments/to-hand.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  ConfirmDialog,
  IconButton,
  LinkButton,
  QueryView,
  ScreenBody,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function RefundPage() {
  const { id = '' } = useParams()
  const t = useT('payments')
  const view = useApi(paymentsApi.refundView, { params: { id }, live: ['payments'] })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('refund.title', { number: view.data?.invoice.number ?? '' })} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-3">
          <QueryView query={view}>{(data) => <GiveBack id={id} view={data} />}</QueryView>
        </div>
      </ScreenBody>
    </div>
  )
}

function GiveBack({ id, view }: { id: string; view: RefundView }) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const onError = (e: unknown) => toast('error', errorText(e))
  /** Thousandths to give back, by line. */
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [tips, setTips] = useState(false)
  const [reason, setReason] = useState('')
  const [terminal, setTerminal] = useState<number | null>(null)
  const [refundId, setRefundId] = useState(newId)
  const preview = useAction(paymentsApi.refundPreview)
  const refund = useAction(paymentsApi.refund, { refreshes: [paymentsApi.refundView, paymentsApi.till] })

  const open = view.invoice.lines.filter((l) => (view.left[l.lineId] ?? 0) > 0)
  const lines = Object.entries(picked)
    .filter(([, qty]) => qty > 0)
    .map(([lineId, qty]) => ({ lineId, qty }))
  const choose = (lineId: string, qty: number) => {
    setPicked({ ...picked, [lineId]: qty })
    preview.reset()
  }
  const everything = () => {
    setPicked(Object.fromEntries(open.map((l) => [l.lineId, view.left[l.lineId] as number])))
    preview.reset()
  }

  const give = (cardDone: boolean) =>
    refund.mutate(
      { params: { id }, body: { refundId, lines, reason: reason.trim(), tips, cardDone } },
      {
        onError: (error) => {
          if (error.code === 'give_back_on_terminal') {
            return setTerminal(Number(error.details.amountFils))
          }
          onError(error)
        },
        onSuccess: () => {
          setRefundId(newId())
          setPicked({})
          setTerminal(null)
          preview.reset()
        },
      },
    )

  const result = refund.data
  return (
    <>
      {result && (
        <div className="grid gap-1 rounded-card border border-line bg-brand-soft p-4" role="status">
          <h2 className="text-xl font-semibold">
            {t('refund.done', { amount: format.money(result.totalFils) })}
          </h2>
          {result.code && (
            <div className="grid gap-2">
              <p>{t('refund.new_code')}</p>
              <Code value={result.code} printable />
            </div>
          )}
          {result.cardReopened && (
            <p className="font-medium" data-testid="card-reopened">
              {t('refund.card_until', {
                end: result.cardReopened.codeEnd,
                date: format.date(result.cardReopened.until),
              })}
            </p>
          )}
          {result.inDoubt && <p className="font-medium text-danger">{t('refund.in_doubt')}</p>}
        </div>
      )}
      {view.handOver && (
        <ToHand key={view.handOver.requestId} id={view.handOver.requestId}>
          {t('refund.hand_over', { amount: format.money(view.handOver.cashFils) })}
        </ToHand>
      )}
      {view.owedFils > 0 && (
        <p role="status" className="rounded-card border border-line bg-warn-soft p-3 text-warn">
          {t('owed.still', { amount: format.money(view.owedFils) })}
        </p>
      )}
      <OwedRefunds invoiceId={id} />
      {open.length === 0 ? (
        <div className="grid justify-items-start gap-3">
          <p>{t(view.owedFils > 0 ? 'refund.nothing_left_to_credit' : 'refund.nothing_left')}</p>
          <LinkButton to="/pos/sales" size="lg">
            {t('till.past_sales')}
          </LinkButton>
        </div>
      ) : (
        <>
          <ul className="grid gap-1">
            {open.map((line) => {
              const left = view.left[line.lineId] as number
              const qty = picked[line.lineId] ?? 0
              return (
                <li
                  key={line.lineId}
                  className="flex min-h-14 items-center justify-between gap-2 rounded-control border border-line bg-surface px-3"
                >
                  <CheckboxField
                    // With what it cost, so that the happy hour's drink and the full price one are told apart.
                    label={`${format.number(left / 1_000)} × ${localName(line)} · ${format.money(
                      Math.round((line.amountFils * left) / line.qty),
                    )}`}
                    checked={qty > 0}
                    onChange={(on) => choose(line.lineId, on ? left : 0)}
                  />
                  {left > 1_000 && left % 1_000 === 0 && qty > 0 && (
                    <div className="flex items-center gap-1">
                      <IconButton
                        size="lg"
                        label={t('refund.fewer')}
                        onClick={() => choose(line.lineId, qty - 1_000)}
                      >
                        <Minus className="size-5" aria-hidden />
                      </IconButton>
                      <span className="num">{format.number(qty / 1_000)}</span>
                      <IconButton
                        size="lg"
                        label={t('refund.more')}
                        disabled={qty >= left}
                        onClick={() => choose(line.lineId, qty + 1_000)}
                      >
                        <Plus className="size-5" aria-hidden />
                      </IconButton>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          <Button size="lg" variant="secondary" onClick={everything}>
            {t('refund.everything')}
          </Button>
          <TextField label={t('refund.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <CheckboxField
            label={t('refund.tips')}
            checked={tips}
            onChange={(on) => {
              setTips(on)
              preview.reset()
            }}
          />
          {preview.data ? (
            <div className="grid gap-2 rounded-card border border-line bg-surface p-4">
              <ul>
                {preview.data.parts.map((part) => (
                  <li key={part.paymentId} className="flex justify-between gap-2">
                    <span>{t(`method.${part.method}`)}</span>
                    <span className="num">{format.money(part.amountFils + part.tipFils)}</span>
                  </li>
                ))}
              </ul>
              <Button
                size="lg"
                variant="danger"
                busy={refund.isPending}
                disabled={reason.trim().length < 2}
                onClick={() => give(false)}
              >
                {t('refund.give', { amount: format.money(preview.data.totalFils) })}
              </Button>
            </div>
          ) : (
            <Button
              size="lg"
              busy={preview.isPending}
              disabled={lines.length === 0}
              onClick={() => preview.mutate({ params: { id }, body: { lines, tips } }, { onError })}
            >
              {t('refund.check')}
            </Button>
          )}
        </>
      )}
      {/* Only a bill nothing was given back from can be opened again. */}
      {view.invoice.lines.every((l) => view.left[l.lineId] === l.qty) && <ReopenBill invoiceId={id} />}
      <ConfirmDialog
        // Nothing left to give back: the answer was lost, but the refund was made.
        open={terminal !== null && open.length > 0}
        onClose={() => setTerminal(null)}
        title={t('refund.terminal_title')}
        body={t('refund.terminal_body', { amount: format.money(terminal ?? 0) })}
        action={t('refund.terminal_done')}
        busy={refund.isPending}
        onConfirm={() => give(true)}
      />
    </>
  )
}
