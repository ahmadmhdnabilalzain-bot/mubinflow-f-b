import { customersApi, type OpenCharge, PaymentInput } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function OpenInvoicesPage() {
  const t = useT('operator')
  const format = useFormat()
  const [paying, setPaying] = useState<OpenCharge | null>(null)
  const [cancelling, setCancelling] = useState<OpenCharge | null>(null)
  const query = useApi(customersApi.openCharges, { every: 30_000 })
  const today = new Date().toISOString().slice(0, 10)
  return (
    <>
      <PageHeader
        title={t('nav.invoices')}
        intro={t('invoice.open_intro')}
        actions={
          <ExportButton
            fileName="open-invoices"
            rows={query.data ?? []}
            columns={[
              { header: t('customers.name'), value: (c) => c.customerName },
              { header: t('invoice.number'), value: (c) => c.invoiceNumber },
              { header: t('invoice.total'), value: (c) => c.totalFils, kind: 'money' },
              { header: t('invoice.due_on'), value: (c) => c.dueOn, kind: 'date' },
            ]}
          />
        }
      />
      <QueryView query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('invoice.none_open')} />
          ) : (
            <Table
              caption={t('nav.invoices')}
              rows={rows}
              rowKey={(c) => c.id}
              columns={[
                {
                  key: 'name',
                  header: t('customers.name'),
                  cell: (c) => (
                    <span className="grid gap-0.5">
                      <Link
                        to={`/operator/customers/${c.customerId}`}
                        className="font-medium text-brand underline"
                      >
                        <bdi>{c.customerName}</bdi>
                      </Link>
                      {/* On a phone the due date has no column of its own. */}
                      <span
                        className={cx('text-sm md:hidden', c.dueOn < today ? 'text-danger' : 'text-ink-soft')}
                      >
                        {t('invoice.due', { date: format.date(c.dueOn) })}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'number',
                  header: t('invoice.number'),
                  optional: true,
                  cell: (c) => (
                    <bdi dir="ltr" className="whitespace-nowrap">
                      {c.invoiceNumber}
                    </bdi>
                  ),
                },
                {
                  key: 'total',
                  header: t('invoice.total'),
                  align: 'end',
                  cell: (c) => format.money(c.totalFils),
                },
                {
                  key: 'due',
                  header: t('invoice.due_on'),
                  optional: true,
                  cell: (c) => (
                    <Badge tone={c.dueOn < today ? 'danger' : 'neutral'}>{format.date(c.dueOn)}</Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: '',
                  align: 'end',
                  cell: (c) => (
                    <Button size="sm" onClick={() => setPaying(c)}>
                      {t('invoice.record_short')}
                    </Button>
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {paying && (
        <RecordPayment
          charge={paying}
          onClose={() => setPaying(null)}
          onTakeBack={() => {
            setCancelling(paying)
            setPaying(null)
          }}
        />
      )}
      {cancelling && <CancelInvoice charge={cancelling} onClose={() => setCancelling(null)} />}
    </>
  )
}

function RecordPayment({
  charge,
  onClose,
  onTakeBack,
}: {
  charge: OpenCharge
  onClose: () => void
  onTakeBack: () => void
}) {
  const t = useT('operator')
  const format = useFormat()
  const errorText = useErrorText('operator')
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10))
  const [method, setMethod] = useState<PaymentInput['method']>('bank_transfer')
  const [reference, setReference] = useState('')
  const record = useAction(customersApi.recordPayment, {
    refreshes: [customersApi.openCharges],
    onDone: onClose,
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    record.mutate({
      params: { id: charge.id },
      body: { customerId: charge.customerId, paidOn, method, reference: reference || null },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('invoice.record')}
      description={`${charge.customerName} · ${format.money(charge.totalFils)}`}
      footer={
        <>
          <Button variant="quiet" onClick={onTakeBack}>
            {t('invoice.cancel')}
          </Button>
          <Button type="submit" form="payment" busy={record.isPending}>
            {t('invoice.record')}
          </Button>
        </>
      }
    >
      <form id="payment" onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('invoice.paid_on')}
          type="date"
          value={paidOn}
          onChange={(e) => setPaidOn(e.target.value)}
        />
        <SelectField
          label={t('invoice.method')}
          value={method}
          onChange={(e) => setMethod(PaymentInput.shape.method.parse(e.target.value))}
          options={PaymentInput.shape.method.options.map((m) => ({
            value: m,
            label: t(`invoice.method_${m}`),
          }))}
        />
        <TextField
          label={t('invoice.reference')}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {record.error && (
          <p role="alert" className="text-danger">
            {errorText(record.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

function CancelInvoice({ charge, onClose }: { charge: OpenCharge; onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [reason, setReason] = useState('')
  const cancel = useAction(customersApi.cancelCharge, {
    refreshes: [customersApi.openCharges],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('invoice.cancel_title', { number: charge.invoiceNumber })}
      description={t('invoice.cancel_body')}
      footer={
        <Button
          variant="danger"
          busy={cancel.isPending}
          disabled={reason.trim().length < 3}
          onClick={() =>
            cancel.mutate({ params: { id: charge.id }, body: { customerId: charge.customerId, reason } })
          }
        >
          {t('invoice.cancel')}
        </Button>
      }
    >
      <TextField label={t('customer.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      {cancel.error && (
        <p role="alert" className="mt-3 text-danger">
          {errorText(cancel.error)}
        </p>
      )}
    </Dialog>
  )
}
