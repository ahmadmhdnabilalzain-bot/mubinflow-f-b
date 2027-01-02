import { type Attempt, paymentsApi } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { CompanyForm } from '@/features/ordering/company-form.tsx'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, ConfirmDialog, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [paymentsApi.check, paymentsApi.doubts, paymentsApi.till]

type Decision = 'taken' | 'not_taken' | 'apply' | 'refund'

/** A payment that is not settled: what is known about it and what can be done now. */
export function AttemptCard({ attempt, connected }: { attempt: Attempt; connected: boolean }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const options = { onError: (e: unknown) => toast('error', errorText(e)) }
  const result = useAction(paymentsApi.cardResult, { refreshes: REFRESH })
  const send = useAction(paymentsApi.sendToTerminal, { refreshes: REFRESH })
  const cancel = useAction(paymentsApi.cancelOnline, { refreshes: REFRESH })
  const resolve = useAction(paymentsApi.resolve, { refreshes: REFRESH })
  const [confirm, setConfirm] = useState<Decision | null>(null)
  const [why, setWhy] = useState<string | null>(null)

  const path = { params: { id: attempt.id } }
  const total = format.money(attempt.amountFils + attempt.tipFils)
  const doubt = attempt.state === 'in_doubt'
  const say = (answer: 'approved' | 'declined' | 'unsure') =>
    result.mutate({ ...path, body: { result: answer } }, options)

  /** The till sent this amount to a card machine, whose word counts. */
  const machine = attempt.method === 'card' && attempt.provider === 'terminal'
  const refused = attempt.problem?.startsWith('machine_declined') ?? false
  const kind = refused
    ? 'machine'
    : attempt.kind === 'refund'
      ? 'refund'
      : attempt.received
        ? 'received'
        : attempt.method === 'card'
          ? 'card'
          : 'online'
  // The money is here and only the company's address stands between it and the invoice.
  const addressMissing = kind === 'received' && attempt.buyerAddressMissing
  const explain =
    kind === 'received' && (addressMissing || attempt.problem === 'buyer_address_needed')
      ? addressMissing
        ? 'doubt.explain.address'
        : 'doubt.explain.address_added'
      : kind === 'machine'
        ? `doubt.explain.${attempt.problem}`
        : (`doubt.explain.${kind}` as const)
  const choose = (decision: Decision, label: string) => ({ decision, label })
  const decisions =
    kind === 'machine'
      ? [choose('not_taken', t('doubt.seen'))]
      : kind === 'refund'
        ? [choose('taken', t('doubt.refund_sent')), choose('refund', t('doubt.refund_again'))]
        : kind === 'received'
          ? [
              ...((attempt.openFils ?? 0) >= attempt.amountFils && !addressMissing
                ? [choose('apply', t('doubt.apply'))]
                : []),
              choose('refund', t('doubt.give_back')),
            ]
          : kind === 'card'
            ? [choose('taken', t('doubt.card_taken')), choose('not_taken', t('doubt.card_not_taken'))]
            : [choose('not_taken', t('doubt.not_paid'))]
  const chosen = decisions.find((d) => d.decision === confirm)?.label ?? ''

  return (
    <div
      className={cx(
        'grid gap-3 rounded-card border-2 p-4',
        doubt ? 'border-warn bg-warn-soft' : 'border-info bg-info-soft',
      )}
      data-attempt={attempt.method}
    >
      <p className="flex flex-wrap items-center justify-between gap-2 text-lg font-semibold">
        <span className="flex items-center gap-2">
          {doubt && <TriangleAlert className="size-5" aria-hidden />}
          {doubt ? t(`doubt.title.${kind}`) : t(`waiting.${attempt.method}`)}
        </span>
        <span className="num">{total}</span>
      </p>
      <p>
        {doubt ? t(explain) : t(`waiting.explain.${attempt.method}`)}
        {attempt.about ? ` (${t('doubt.bill', { bill: attempt.about })})` : ''}
      </p>
      {doubt && addressMissing && attempt.checkId && (
        <CompanyForm checkId={attempt.checkId} buyer={attempt.buyer} addressNeeded />
      )}
      <div className="flex flex-wrap gap-2">
        {!doubt && machine && (
          <>
            {connected && (
              <Button size="lg" busy={send.isPending} onClick={() => send.mutate(path, options)}>
                {t('card.send')}
              </Button>
            )}
            <Button size="lg" variant="secondary" busy={result.isPending} onClick={() => say('declined')}>
              {t('card.stop')}
            </Button>
          </>
        )}
        {!doubt && attempt.method === 'card' && !machine && (
          <>
            {connected && (
              <Button size="lg" busy={send.isPending} onClick={() => send.mutate(path, options)}>
                {t('card.send')}
              </Button>
            )}
            <Button size="lg" busy={result.isPending} onClick={() => say('approved')}>
              {t('card.approved')}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => say('declined')}>
              {t('card.declined')}
            </Button>
            <Button size="lg" variant="quiet" onClick={() => say('unsure')}>
              {t('card.unsure')}
            </Button>
          </>
        )}
        {!doubt && attempt.method === 'online' && (
          <Button
            size="lg"
            variant="secondary"
            busy={cancel.isPending}
            onClick={() => cancel.mutate(path, options)}
          >
            {t('waiting.close_page')}
          </Button>
        )}
        {doubt && kind === 'card' && attempt.provider === 'terminal' && (
          <Button size="lg" busy={send.isPending} onClick={() => send.mutate(path, options)}>
            {t('card.ask')}
          </Button>
        )}
        {doubt &&
          decisions.map(({ decision, label }) => (
            <Button
              key={decision}
              size="lg"
              variant="secondary"
              onClick={() => (machine && decision === 'taken' ? setWhy('') : setConfirm(decision))}
            >
              {label}
            </Button>
          ))}
      </div>
      {why !== null && (
        <Dialog open onClose={() => setWhy(null)} title={t('doubt.card_taken')}>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              resolve.mutate(
                { ...path, body: { decision: 'taken', reason: why.trim() } },
                { ...options, onSuccess: () => setWhy(null) },
              )
            }}
          >
            <p className="rounded-card bg-warn-soft p-3">{t('doubt.unconfirmed', { amount: total })}</p>
            <TextField
              label={t('doubt.why')}
              value={why}
              autoFocus
              onChange={(e) => setWhy(e.target.value)}
            />
            <Button type="submit" size="lg" busy={resolve.isPending} disabled={why.trim().length < 2}>
              {t('doubt.card_taken')}
            </Button>
          </form>
        </Dialog>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={chosen}
        body={
          confirm === 'refund' && attempt.method === 'card'
            ? t('doubt.confirm_card_back', { amount: total })
            : t('doubt.confirm', { amount: total })
        }
        action={chosen}
        busy={resolve.isPending}
        onConfirm={() => {
          if (!confirm) return
          resolve.mutate(
            { ...path, body: { decision: confirm } },
            { ...options, onSettled: () => setConfirm(null) },
          )
        }}
      />
    </div>
  )
}
