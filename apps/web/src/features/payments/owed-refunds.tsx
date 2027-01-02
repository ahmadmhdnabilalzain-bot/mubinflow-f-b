import { type OwedRefund, paymentsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { CodeDialog } from '@/features/payments/code.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, ConfirmDialog, useErrorText, useToast } from '@/shared/ui'

/**
 * Money credited away from the till and still to be handed over. Nothing is shown while nothing is owed.
 * With an invoice, only what is owed on that one.
 */
export function OwedRefunds({ invoiceId }: { invoiceId?: string }) {
  const t = useT('payments')
  const { can } = useSession()
  const query = useApi(paymentsApi.owedRefunds, { live: ['payments'], enabled: can('payments.view') })
  // Kept here: the row that made a new card code is gone from the list by the time it is read.
  const [code, setCode] = useState<string | null>(null)
  const rows = (query.data ?? []).filter((r) => !invoiceId || r.invoiceId === invoiceId)
  const dialog = <CodeDialog code={code} onClose={() => setCode(null)} />
  if (rows.length === 0) return dialog
  return (
    <div data-no-print>
      {dialog}
      <Card title={t('owed.title')}>
        <p className="mb-3 text-ink-soft">{t('owed.intro')}</p>
        <ul className="grid gap-2" aria-label={t('owed.title')}>
          {rows.map((row) => (
            <Owed key={row.id} row={row} onCode={setCode} />
          ))}
        </ul>
      </Card>
    </div>
  )
}

function Owed({ row, onCode }: { row: OwedRefund; onCode: (code: string) => void }) {
  const t = useT('payments')
  const format = useFormat()
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [terminal, setTerminal] = useState<number | null>(null)
  const give = useAction(paymentsApi.giveOwed, {
    refreshes: [paymentsApi.owedRefunds, paymentsApi.till, paymentsApi.refundView],
  })
  const run = (cardDone: boolean) =>
    give.mutate(
      { params: { id: row.id }, body: { cardDone } },
      {
        onSuccess: (result) => {
          setTerminal(null)
          if (result.code) onCode(result.code)
          if (result.cardReopened) {
            const { codeEnd: end, until } = result.cardReopened
            toast('done', t('refund.card_until', { end, date: format.date(until) }))
          }
          const amount = format.money(result.totalFils)
          if (result.inDoubt) toast('error', t('refund.in_doubt'))
          else if (result.cashFils > 0) toast('done', t('refund.hand_over', { amount }))
          else toast('done', t('refund.done', { amount }))
        },
        onError: (error) => {
          if (error.code === 'give_back_on_terminal') {
            return setTerminal(Number(error.details.amountFils))
          }
          toast('error', errorText(error))
        },
      },
    )
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line p-3">
      <div>
        <p className="font-semibold">
          <span className="num">{format.money(row.owedFils)}</span>
          {row.customer && (
            <>
              {' · '}
              <bdi>{row.customer}</bdi>
            </>
          )}
        </p>
        <p className="text-sm text-ink-soft">
          <bdi dir="ltr">{row.creditNoteNumber}</bdi> · <bdi dir="ltr">{row.invoiceNumber}</bdi> ·{' '}
          {row.methods.map((m) => t(`method.${m}`)).join(', ')} · {format.date(row.at)} ·{' '}
          <bdi>{row.reason}</bdi>
        </p>
      </div>
      {can('payments.refund') && (
        <Button size="lg" variant="secondary" busy={give.isPending} onClick={() => run(false)}>
          {t('owed.give')}
        </Button>
      )}
      <ConfirmDialog
        open={terminal !== null}
        onClose={() => setTerminal(null)}
        title={t('refund.terminal_title')}
        body={t('refund.terminal_body', { amount: format.money(terminal ?? 0) })}
        action={t('refund.terminal_done')}
        busy={give.isPending}
        onConfirm={() => run(true)}
      />
    </li>
  )
}
