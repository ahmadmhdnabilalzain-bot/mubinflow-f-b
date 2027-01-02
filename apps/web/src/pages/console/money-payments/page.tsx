import { PAID_BEFORE, PAYMENT_METHODS, type PaymentRow, paymentsApi } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { OwedRefunds } from '@/features/payments/owed-refunds.tsx'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
} from '@/shared/ui'

const isNewMoney = (method: PaymentRow['method']) =>
  method !== 'house_account' && !PAID_BEFORE.includes(method)

export default function PaymentsPage() {
  const t = useT('payments')
  const format = useFormat()
  // After midnight the day that is closing is still yesterday.
  const { branch } = useSession()
  const today = businessDay(new Date(), branch.closingHour)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [method, setMethod] = useState<'' | (typeof PAYMENT_METHODS)[number]>('')
  const query = useApi(paymentsApi.list, {
    query: { from, to, ...(method ? { method } : {}) },
    live: ['payments'],
    keepPrevious: true,
  })
  const rows = query.data ?? []
  const signed = (row: PaymentRow) => (row.kind === 'refund' ? -1 : 1) * (row.amountFils + row.tipFils)
  const kind = (row: PaymentRow) =>
    row.kind === 'refund' ? t('list.refund') : t(`list.purpose.${row.purpose}`)
  const about = (row: PaymentRow) => row.invoiceNumber ?? row.detail ?? ''
  return (
    <>
      <PageHeader
        title={t('nav.payments')}
        intro={t('list.intro')}
        actions={
          <>
            <ExportButton
              fileName={`payments-${from}-${to}`}
              rows={rows}
              columns={[
                { header: t('list.when'), kind: 'datetime', value: (r) => r.takenAt },
                { header: t('list.what'), value: kind },
                { header: t('list.how'), value: (r) => t(`method.${r.method}`) },
                { header: t('list.about'), value: about },
                { header: t('list.by'), value: (r) => r.by },
                { header: t('list.amount'), kind: 'money', value: signed },
                { header: t('report.tips'), kind: 'money', value: (r) => r.tipFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:w-3/4" data-no-print>
        <TextField
          label={t('list.from')}
          type="date"
          value={from}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
        />
        <TextField
          label={t('list.to')}
          type="date"
          value={to}
          onChange={(e) => e.target.value && setTo(e.target.value)}
        />
        <SelectField
          label={t('list.how')}
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
          placeholder={t('list.every_method')}
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}`) }))}
        />
      </div>
      <div className="mb-4 empty:hidden">
        <OwedRefunds />
      </div>
      <QueryView query={query}>
        {() =>
          rows.length === 0 ? (
            <EmptyState
              title={t('list.none')}
              body={t('list.none_hint')}
              action={<LinkButton to="/pos/till">{t('nav.till')}</LinkButton>}
            />
          ) : (
            <>
              <div className="mb-4 lg:w-1/3">
                <Stat
                  label={t('list.total')}
                  value={format.money(
                    // Asked for one way of paying, its sum is what is wanted; otherwise only money that came in.
                    rows.filter((r) => method || isNewMoney(r.method)).reduce((sum, r) => sum + signed(r), 0),
                  )}
                  {...(method ? {} : { note: t('list.total_hint') })}
                />
              </div>
              <Table
                caption={t('nav.payments')}
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'when', header: t('list.when'), cell: (r) => format.dateTime(r.takenAt) },
                  { key: 'what', header: t('list.what'), optional: true, cell: kind },
                  { key: 'how', header: t('list.how'), cell: (r) => t(`method.${r.method}`) },
                  {
                    key: 'about',
                    header: t('list.about'),
                    optional: true,
                    cell: (r) => <bdi>{about(r)}</bdi>,
                  },
                  { key: 'by', header: t('list.by'), optional: true, cell: (r) => r.by },
                  {
                    key: 'amount',
                    header: t('list.amount'),
                    align: 'end',
                    cell: (r) => format.money(signed(r)),
                  },
                ]}
              />
            </>
          )
        }
      </QueryView>
    </>
  )
}
