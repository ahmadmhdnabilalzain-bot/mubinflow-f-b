import { type Deposit, type DepositChoiceKind, paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, LinkButton, TextField, useErrorText, useToast } from '@/shared/ui'
import { DepositFate } from './deposit-fate.tsx'

const REFRESH = [paymentsApi.check, paymentsApi.deposits, paymentsApi.till]

function useAnswer() {
  const toast = useToast()
  const errorText = useErrorText('payments')
  const answer = useAction(paymentsApi.answerDeposit, { refreshes: REFRESH })
  return { answer, onError: (e: unknown) => toast('error', errorText(e)) }
}

/**
 * The deposit taken for this very order. It comes off by itself with the first money, so every button asks only
 * what is left. Setting it aside takes a reason, and says what becomes of it.
 */
export function OwnDeposit({
  orderId,
  deposit,
  openFils,
  tipFils,
  busy,
  onTake,
}: {
  orderId: string
  deposit: Deposit
  openFils: number
  tipFils: number
  busy: boolean
  onTake: (amountFils: number) => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const { answer, onError } = useAnswer()
  const [asking, setAsking] = useState(false)
  const [choice, setChoice] = useState<DepositChoiceKind | null>(null)
  const [reason, setReason] = useState('')
  const amountFils = Math.min(openFils, deposit.leftFils)
  const overFils = deposit.leftFils - amountFils
  const answered = choice !== null && reason.trim().length >= 2
  const say = (useOnBill: boolean, done: () => void) => {
    if (!choice) return
    answer.mutate(
      { params: { id: orderId }, body: { useOnBill, choice, reason: reason.trim() } },
      { onError, onSuccess: done },
    )
  }
  const why = (
    <TextField label={t('deposit.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
  )
  return (
    <section
      aria-labelledby={`held-${deposit.id}`}
      className="grid gap-3 rounded-card border-2 border-brand bg-brand-soft p-3"
    >
      <div>
        <h2 id={`held-${deposit.id}`} className="text-xl font-semibold">
          {t('pay.deposit_held')}: <span className="num">{format.money(deposit.leftFils)}</span>
        </h2>
        <p className="font-medium">
          {t('pay.deposit_then_left')}: <span className="num">{format.money(openFils - amountFils)}</span>
        </p>
        {overFils === 0 && openFils > amountFils && <p className="text-sm">{t('deposit.comes_off')}</p>}
        {tipFils > 0 && <p role="alert">{t('errors.no_tip_from_deposit')}</p>}
      </div>
      {overFils > 0 && (
        <>
          <DepositFate
            legend={t('deposit.over', { amount: format.money(overFils) })}
            value={choice}
            onChange={setChoice}
          />
          {why}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="lg"
          autoFocus
          busy={busy || answer.isPending}
          disabled={tipFils > 0 || amountFils <= 0 || (overFils > 0 && !answered)}
          onClick={() => (overFils > 0 ? say(true, () => onTake(amountFils)) : onTake(amountFils))}
        >
          {t('pay.use_deposit', { amount: format.money(amountFils) })}
        </Button>
        <Button size="lg" variant="secondary" onClick={() => setAsking(true)}>
          {t('deposit.set_aside')}
        </Button>
      </div>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t('deposit.set_aside_title', { amount: format.money(deposit.leftFils) })}
        footer={
          <Button
            size="lg"
            busy={answer.isPending}
            disabled={!answered}
            onClick={() => say(false, () => setAsking(false))}
          >
            {t('deposit.set_aside')}
          </Button>
        }
      >
        <div className="grid gap-3">
          <DepositFate legend={t('deposit.what_happens')} value={choice} onChange={setChoice} />
          {why}
        </div>
      </Dialog>
    </section>
  )
}

/** What was said about a deposit that is not used on this bill. */
export function DepositSetAside({ deposit }: { deposit: Deposit }) {
  const t = useT('payments')
  const format = useFormat()
  const give = deposit.setAside === 'give_back'
  return (
    <div className="grid gap-2 rounded-card border-2 border-warn bg-warn-soft p-3" role="status">
      <p className="font-semibold">
        {give ? t('deposit.give_note', { amount: format.money(deposit.leftFils) }) : t('deposit.kept_note')}
      </p>
      {give && (
        <LinkButton to="/pos/deposits" size="lg">
          {t('deposit.give_back')}
        </LinkButton>
      )}
    </div>
  )
}
