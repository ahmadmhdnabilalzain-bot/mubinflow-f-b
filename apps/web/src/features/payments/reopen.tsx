import { orderingApi, type PayView, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ConfirmDialog, Dialog, LinkButton, TextField, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [paymentsApi.check, paymentsApi.till, orderingApi.order, orderingApi.board]

/** On a closed bill: open it again to correct it, with a reason. The server asks for a manager where needed. */
export function ReopenBill({ invoiceId }: { invoiceId: string }) {
  const t = useT('payments')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const reopen = useAction(paymentsApi.reopen, { refreshes: REFRESH })
  const submit = () =>
    reopen.mutate(
      { params: { id: invoiceId }, body: { reason: reason.trim() } },
      {
        onError: (e) => toast('error', errorText(e)),
        onSuccess: (done) => navigate(`/pos/order/${done.orderId}`),
      },
    )
  return (
    <>
      <Button size="lg" variant="secondary" onClick={() => setOpen(true)}>
        {t('reopen.action')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('reopen.action')}
        description={t('reopen.explain')}
        footer={
          <Button size="lg" busy={reopen.isPending} disabled={reason.trim().length < 2} onClick={submit}>
            {t('reopen.confirm')}
          </Button>
        }
      >
        <TextField label={t('reopen.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>
    </>
  )
}

/** A corrected bill that needs no more money: give back what is over, or just issue the new invoice. */
export function ReopenedBalance({ view }: { view: PayView }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [refundId] = useState(newId)
  const [terminal, setTerminal] = useState<number | null>(null)
  const give = useAction(paymentsApi.giveBackExcess, { refreshes: REFRESH })
  const settle = useAction(paymentsApi.settleReopened, { refreshes: REFRESH })
  const over = -view.openFils
  const back = (cardDone: boolean) =>
    give.mutate(
      { params: { id: view.checkId }, body: { refundId, cardDone } },
      {
        onError: (error) => {
          if (error.code === 'give_back_on_terminal') return setTerminal(Number(error.details.amountFils))
          toast('error', errorText(error))
        },
        onSuccess: (done) => {
          setTerminal(null)
          if (done.cashFils > 0) {
            toast('done', t('refund.hand_over', { amount: format.money(done.cashFils) }))
          }
        },
      },
    )
  return (
    <div className="mx-auto grid max-w-md gap-3 py-8 text-center">
      <p className="text-ink-soft">{t('reopen.now', { total: format.money(view.totalFils) })}</p>
      {over > 0 ? (
        <>
          <h2 className="text-2xl font-semibold">{t('reopen.over', { amount: format.money(over) })}</h2>
          <Button size="lg" busy={give.isPending} onClick={() => back(false)}>
            {t('reopen.give_back', { amount: format.money(over) })}
          </Button>
        </>
      ) : (
        <Button
          size="lg"
          busy={settle.isPending}
          onClick={() =>
            settle.mutate({ params: { id: view.checkId } }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('reopen.close')}
        </Button>
      )}
      <LinkButton to={`/pos/order/${view.orderId}`} size="lg" variant="quiet">
        {t('pay.order')}
      </LinkButton>
      <ConfirmDialog
        open={terminal !== null}
        onClose={() => setTerminal(null)}
        title={t('refund.terminal_title')}
        body={t('refund.terminal_body', { amount: format.money(terminal ?? 0) })}
        action={t('refund.terminal_done')}
        busy={give.isPending}
        onConfirm={() => back(true)}
      />
    </div>
  )
}
