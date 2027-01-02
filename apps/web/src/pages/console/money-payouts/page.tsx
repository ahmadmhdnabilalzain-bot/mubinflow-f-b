import { type PaymentRow, paymentsApi } from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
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

const signed = (row: PaymentRow) => (row.kind === 'refund' ? -1 : 1) * (row.amountFils + row.tipFils)

/** When a card or online company pays into the bank: tick what it paid for and record the fee. */
export default function PayoutsPage() {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const today = localDate(new Date())
  const [method, setMethod] = useState<'card' | 'online'>('card')
  const [date, setDate] = useState(today)
  const [provider, setProvider] = useState('')
  const [net, setNet] = useState<number | null>(null)
  const [vat, setVat] = useState<number | null>(null)
  const [left, setLeft] = useState<string[]>([])
  const [id, setId] = useState(newId)
  const waiting = useApi(paymentsApi.unsettled, { query: { method, until: date }, live: ['payments'] })
  const history = useApi(paymentsApi.settlements, { live: ['payments'] })
  const record = useAction(paymentsApi.recordSettlement, {
    refreshes: [paymentsApi.unsettled, paymentsApi.settlements],
    onDone: () => {
      setId(newId())
      setNet(null)
      setVat(null)
      setLeft([])
      toast('done', t('payout.recorded'))
    },
  })
  const chosen = (waiting.data ?? []).filter((r) => !left.includes(r.id))
  const gross = chosen.reduce((sum, r) => sum + signed(r), 0)
  const fee = net === null ? 0 : gross - net - (vat ?? 0)
  return (
    <>
      <PageHeader title={t('nav.payouts')} intro={t('payout.intro')} actions={<PrintButton />} />
      <form
        className="mb-8 grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          record.mutate(
            {
              params: { id },
              body: {
                method,
                provider: provider.trim(),
                date,
                netFils: net ?? 0,
                feeFils: fee,
                feeVatFils: vat ?? 0,
                paymentIds: chosen.map((r) => r.id),
              },
            },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label={t('list.how')}
            value={method}
            onChange={(e) => {
              setMethod(e.target.value as 'card' | 'online')
              setLeft([])
            }}
            options={[
              { value: 'card', label: t('method.card') },
              { value: 'online', label: t('method.online') },
            ]}
          />
          <TextField
            label={t('payout.date')}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <TextField
            label={t('payout.provider')}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          />
        </div>
        <QueryView query={waiting}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('payout.nothing')} body={t('payout.nothing_hint')} />
            ) : (
              <>
                <ul className="max-h-72 overflow-y-auto rounded-card border border-line bg-surface p-3">
                  {rows.map((row) => (
                    <li key={row.id}>
                      <CheckboxField
                        label={`${format.dateTime(row.takenAt)} · ${row.invoiceNumber ?? row.detail ?? ''} · ${format.money(signed(row))}`}
                        checked={!left.includes(row.id)}
                        onChange={(on) => setLeft(on ? left.filter((x) => x !== row.id) : [...left, row.id])}
                      />
                    </li>
                  ))}
                </ul>
                <div className="grid gap-3 sm:grid-cols-3">
                  <MoneyField label={t('payout.net')} value={net} onChange={setNet} />
                  <MoneyField label={t('payout.vat')} value={vat} onChange={setVat} />
                  <p className="self-end">
                    {t('payout.sum', { gross: format.money(gross), fee: format.money(fee) })}
                  </p>
                </div>
                <Button
                  type="submit"
                  className="justify-self-start"
                  busy={record.isPending}
                  disabled={!provider.trim() || net === null || fee < 0 || chosen.length === 0}
                >
                  {t('payout.record')}
                </Button>
              </>
            )
          }
        </QueryView>
      </form>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('payout.history')}</h2>
        <ExportButton
          fileName="payouts"
          rows={history.data ?? []}
          columns={[
            { header: t('payout.date'), value: (p) => p.date },
            { header: t('payout.provider'), value: (p) => p.provider },
            { header: t('payout.gross'), kind: 'money', value: (p) => p.grossFils },
            { header: t('payout.fee'), kind: 'money', value: (p) => p.feeFils },
            { header: t('payout.vat'), kind: 'money', value: (p) => p.feeVatFils },
            { header: t('payout.net'), kind: 'money', value: (p) => p.netFils },
          ]}
        />
      </div>
      <QueryView query={history}>
        {(list) =>
          list.length === 0 ? (
            <p className="text-ink-soft">{t('payout.no_history')}</p>
          ) : (
            <Table
              caption={t('payout.history')}
              rows={list}
              rowKey={(p) => p.id}
              columns={[
                { key: 'date', header: t('payout.date'), cell: (p) => format.date(p.date) },
                { key: 'provider', header: t('payout.provider'), cell: (p) => p.provider },
                {
                  key: 'gross',
                  header: t('payout.gross'),
                  align: 'end',
                  optional: true,
                  cell: (p) => format.money(p.grossFils),
                },
                {
                  key: 'fee',
                  header: t('payout.fee'),
                  align: 'end',
                  optional: true,
                  cell: (p) => format.money(p.feeFils + p.feeVatFils),
                },
                { key: 'net', header: t('payout.net'), align: 'end', cell: (p) => format.money(p.netFils) },
              ]}
            />
          )
        }
      </QueryView>
    </>
  )
}
