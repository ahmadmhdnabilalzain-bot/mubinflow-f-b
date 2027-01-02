import { type Chargeback, type PaymentRow, paymentsApi } from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const HALF_A_YEAR = 180 * 86_400_000

/** Money card companies take back: when to answer, and how each case ended. */
export default function ChargebacksPage() {
  const t = useT('payments')
  const format = useFormat()
  const navigate = useNavigate()
  const query = useApi(paymentsApi.chargebacks, { live: ['payments'] })
  const [adding, setAdding] = useState(false)
  const rows = query.data ?? []
  const today = localDate(new Date())
  const state = (c: Chargeback) => {
    if (c.state !== 'open') return t(`chargeback.state_${c.state}`)
    if (!c.answerBy) return t('chargeback.state_open')
    return t(c.answerBy < today ? 'chargeback.late' : 'chargeback.answer_by', {
      date: format.date(c.answerBy),
    })
  }
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
      {t('chargeback.add')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('nav.chargebacks')}
        intro={t('chargeback.intro')}
        actions={
          <>
            {add}
            <ExportButton
              fileName={`chargebacks-${today}`}
              rows={rows}
              columns={[
                { header: t('chargeback.received'), value: (c) => c.receivedOn },
                { header: t('chargeback.amount'), kind: 'money', value: (c) => c.amountFils },
                { header: t('chargeback.fee'), kind: 'money', value: (c) => c.feeFils },
                { header: t('chargeback.invoice'), value: (c) => c.invoiceNumber },
                { header: t('chargeback.slip'), value: (c) => c.slip },
                { header: t('chargeback.reason'), value: (c) => c.reason },
                { header: t('chargeback.state'), value: state },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={query}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('chargeback.empty')} body={t('chargeback.empty_body')} action={add} />
          ) : (
            <Table
              caption={t('nav.chargebacks')}
              rows={list}
              rowKey={(c) => c.id}
              onOpen={(c) => navigate(`/money/chargebacks/${c.id}`)}
              columns={[
                {
                  key: 'what',
                  header: t('chargeback.case'),
                  cell: (c) => `${c.invoiceNumber ?? '—'} · ${c.reason}`,
                },
                {
                  key: 'day',
                  header: t('chargeback.received'),
                  optional: true,
                  cell: (c) => format.date(c.receivedOn),
                },
                { key: 'state', header: t('chargeback.state'), cell: state },
                {
                  key: 'amount',
                  header: t('chargeback.amount'),
                  align: 'end',
                  cell: (c) => format.money(c.amountFils),
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && <Record onClose={() => setAdding(false)} />}
    </>
  )
}

function Record({ onClose }: { onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const navigate = useNavigate()
  const [id] = useState(newId)
  const [range] = useState(() => ({
    from: localDate(new Date(Date.now() - HALF_A_YEAR)),
    to: localDate(new Date()),
  }))
  const payments = useApi(paymentsApi.list, { query: range })
  const choices = (payments.data ?? []).filter(
    (p: PaymentRow) => p.kind === 'payment' && (p.method === 'card' || p.method === 'online'),
  )
  const [paymentId, setPaymentId] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [fee, setFee] = useState<number | null>(null)
  const [receivedOn, setReceivedOn] = useState(range.to)
  const [answerBy, setAnswerBy] = useState('')
  const [reason, setReason] = useState('')
  const [moneyTaken, setMoneyTaken] = useState(true)
  const record = useAction(paymentsApi.recordChargeback, {
    refreshes: [paymentsApi.chargebacks],
    onDone: () => navigate(`/money/chargebacks/${id}`),
  })
  const label = (p: PaymentRow) =>
    `${format.date(p.businessDay)} · ${p.invoiceNumber ?? '—'} · ${format.money(p.amountFils + p.tipFils)}`
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('chargeback.add')}
      footer={
        <Button
          busy={record.isPending}
          disabled={!paymentId || !amount || reason.trim().length < 2}
          onClick={() =>
            record.mutate(
              {
                params: { id },
                body: {
                  paymentId,
                  amountFils: amount ?? 0,
                  feeFils: fee ?? 0,
                  receivedOn,
                  answerBy: answerBy || null,
                  reason: reason.trim(),
                  moneyTaken,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('chargeback.which')}
          value={paymentId}
          placeholder={t('chargeback.choose')}
          onChange={(e) => {
            setPaymentId(e.target.value)
            const chosen = choices.find((p) => p.id === e.target.value)
            setAmount(chosen ? chosen.amountFils + chosen.tipFils : null)
          }}
          options={choices.map((p) => ({ value: p.id, label: label(p) }))}
        />
        <MoneyField label={t('chargeback.amount')} value={amount} onChange={setAmount} />
        <MoneyField label={t('chargeback.fee')} value={fee} onChange={setFee} />
        <TextField
          label={t('chargeback.received')}
          type="date"
          value={receivedOn}
          onChange={(e) => e.target.value && setReceivedOn(e.target.value)}
        />
        <TextField
          label={t('chargeback.answer')}
          type="date"
          value={answerBy}
          onChange={(e) => setAnswerBy(e.target.value)}
        />
        <TextField
          label={t('chargeback.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <CheckboxField label={t('chargeback.money_taken')} checked={moneyTaken} onChange={setMoneyTaken} />
      </div>
    </Dialog>
  )
}
