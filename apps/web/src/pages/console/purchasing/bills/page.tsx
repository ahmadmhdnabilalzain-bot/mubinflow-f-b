import { type BillDetail, purchasingApi, type SupplierBill } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useSupplierName } from '@/entities/supplier'
import { BillForm } from '@/features/purchasing/bill-form'
import { Drafts, ReadBillButton, ReaderSettingsPanel } from '@/features/purchasing/reading'
import { QtyField, useUnits } from '@/features/stock/units'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const tone = { open: 'warn', part_paid: 'info', paid: 'good' } as const

export default function BillsPage() {
  const t = useT('purchasing')
  const supplierName = useSupplierName()
  const format = useFormat()
  const { can } = useSession()
  const bills = useApi(purchasingApi.bills, { live: ['purchasing'] })
  const [search] = useSearchParams()
  // Opened from a received e-invoice.
  const einvoiceId = search.get('einvoice')
  const errorText = useErrorText('purchasing')
  const toast = useToast()
  const navigate = useNavigate()
  const start = useAction(purchasingApi.draftFromEInvoice, {
    refreshes: [purchasingApi.billDrafts],
    onDone: ({ id }) => {
      if (id) return navigate(`/purchasing/bills/read/${id}`, { replace: true })
      toast('done', t('bills.einvoice_was_entered'))
      navigate('/purchasing/bills', { replace: true })
    },
  })
  const { mutate: startDraft } = start
  useEffect(() => {
    if (einvoiceId) startDraft({ params: { id: einvoiceId } })
  }, [einvoiceId, startDraft])
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <PageHeader
        title={t('bills.title')}
        intro={t('bills.intro')}
        actions={
          <>
            <ExportButton
              fileName="supplier-bills"
              rows={bills.data ?? []}
              columns={[
                { header: t('suppliers.one'), value: supplierName },
                { header: t('bills.number'), value: (b) => b.number },
                { header: t('bills.date'), kind: 'date', value: (b) => b.date },
                { header: t('bills.due'), kind: 'date', value: (b) => b.dueDate },
                { header: t('bills.net'), kind: 'money', value: (b) => b.netFils },
                { header: t('bills.vat'), kind: 'money', value: (b) => b.vatFils },
                { header: t('bills.claim'), kind: 'money', value: (b) => b.recoverableVatFils },
                { header: t('bills.total'), kind: 'money', value: (b) => b.totalFils },
                { header: t('bills.paid'), kind: 'money', value: (b) => b.paidFils },
                { header: t('bills.credited'), kind: 'money', value: (b) => b.creditedFils },
              ]}
            />
            <PrintButton />
            {can('purchasing.bills') && <ReadBillButton />}
            {can('purchasing.bills') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('bills.add')}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3">
        <ReaderSettingsPanel />
        {can('purchasing.bills') && <Drafts />}
      </div>
      <QueryView query={bills}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('bills.empty')} body={t('bills.empty_body')} />
          ) : (
            <Table
              caption={t('bills.title')}
              rows={list}
              rowKey={(b) => b.id}
              onOpen={(b: SupplierBill) => setOpen(b.id)}
              columns={[
                {
                  key: 'supplier',
                  header: t('suppliers.one'),
                  cell: (b) => (
                    <span>
                      {supplierName(b)}
                      <bdi className="block text-sm text-ink-soft">{b.number}</bdi>
                    </span>
                  ),
                },
                { key: 'date', header: t('bills.date'), optional: true, cell: (b) => format.date(b.date) },
                { key: 'due', header: t('bills.due'), optional: true, cell: (b) => format.date(b.dueDate) },
                {
                  key: 'total',
                  header: t('bills.total'),
                  align: 'end',
                  cell: (b) => format.money(b.totalFils),
                },
                {
                  key: 'status',
                  header: t('bills.status'),
                  cell: (b) => <Badge tone={tone[b.status]}>{t(`bill_status.${b.status}`)}</Badge>,
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && (
        <Dialog open onClose={() => setAdding(false)} kind="panel" title={t('bills.add')}>
          <BillForm onSaved={() => setAdding(false)} />
        </Dialog>
      )}
      {start.error && (
        <p role="alert" className="text-danger">
          {errorText(start.error)}
        </p>
      )}
      {open && <OneBill id={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function OneBill({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('purchasing')
  const supplierName = useSupplierName()
  const format = useFormat()
  const { can } = useSession()
  const bill = useApi(purchasingApi.bill, { params: { id }, live: ['purchasing'] })
  const buy = useApi(purchasingApi.ingredients)
  const [crediting, setCrediting] = useState(false)
  const data = bill.data
  if (crediting && data) return <Credit bill={data} onClose={() => setCrediting(false)} />
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={data ? `${supplierName(data)} ${data.number}` : t('common:loading')}
      footer={
        can('purchasing.bills') && data ? (
          <Button variant="secondary" onClick={() => setCrediting(true)}>
            {t('credit.add')}
          </Button>
        ) : undefined
      }
    >
      <QueryView query={bill}>
        {(b) => (
          <div className="grid gap-4">
            <p>
              <Badge tone={tone[b.status]}>{t(`bill_status.${b.status}`)}</Badge>
              <span className="ms-2 text-ink-soft">
                {t('bills.due_on', { date: format.date(b.dueDate) })}
              </span>
            </p>
            <ul className="grid gap-2">
              {b.lines.map((l) => {
                const unit = buy.data?.ingredients.find((x) => x.id === l.ingredientId)?.baseUnit ?? 'pc'
                return (
                  <li key={l.id} className="border-b border-line pb-2">
                    <div className="flex justify-between gap-3">
                      <span>{l.description}</span>
                      <span className="num">{format.money(l.netFils)}</span>
                    </div>
                    {l.writeOffMonths !== null && (
                      <p className="text-sm text-ink-soft">{t(`years.${l.writeOffMonths / 12}`)}</p>
                    )}
                    {!!l.qtyDifference && (
                      <p className="text-sm text-warn">
                        {t(l.qtyDifference > 0 ? 'bills.more_than_received' : 'bills.less_than_received', {
                          qty: format.qty(Math.abs(l.qtyDifference), unit),
                        })}
                      </p>
                    )}
                    {!!l.priceDifferenceFils && (
                      <p className="text-sm text-warn">
                        {t(l.priceDifferenceFils > 0 ? 'bills.dearer' : 'bills.cheaper', {
                          amount: format.money(Math.abs(l.priceDifferenceFils)),
                        })}
                      </p>
                    )}
                    {!!l.orderDifferenceFils && (
                      <p className="text-sm text-warn">
                        {t(l.orderDifferenceFils > 0 ? 'bills.above_order' : 'bills.below_order', {
                          amount: format.money(Math.abs(l.orderDifferenceFils)),
                        })}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
            <dl className="grid grid-cols-2 gap-1">
              {(
                [
                  ['bills.net', b.netFils],
                  ['bills.vat', b.vatFils],
                  ['bills.claim', b.recoverableVatFils],
                  ['bills.total', b.totalFils],
                  ['bills.paid', b.paidFils],
                  ['bills.credited', b.creditedFils],
                ] as const
              ).map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="text-ink-soft">{t(key)}</dt>
                  <dd className="text-end num">{format.money(value)}</dd>
                </div>
              ))}
            </dl>
            {b.credits.map((c) => (
              <p key={c.id} className="text-sm">
                {t('credit.one', {
                  number: c.number,
                  date: format.date(c.date),
                  amount: format.money(c.totalFils),
                })}{' '}
                {c.reason}
              </p>
            ))}
            {b.note && <p>{b.note}</p>}
            {b.fileId && (
              <a
                className="font-medium text-brand underline"
                href={fileUrl(b.fileId)}
                target="_blank"
                rel="noreferrer"
              >
                {t('bills.open_file')}
              </a>
            )}
          </div>
        )}
      </QueryView>
    </Dialog>
  )
}

function Credit({ bill, onClose }: { bill: BillDetail; onClose: () => void }) {
  const t = useT('purchasing')
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const buy = useApi(purchasingApi.ingredients)
  const [number, setNumber] = useState('')
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [lines, setLines] = useState<Record<string, { net: number | null; returned: number | null }>>({})
  const save = useAction(purchasingApi.creditBill, {
    refreshes: [purchasingApi.bill, purchasingApi.bills],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const ready = bill.lines.flatMap((l) => {
    const entry = lines[l.id]
    if (!entry?.net) return []
    // VAT comes back in the same proportion as it was charged on the line.
    const vatFils = l.netFils ? Math.round((l.vatFils * entry.net) / l.netFils) : 0
    return [{ billLineId: l.id, netFils: entry.net, vatFils, returnedQty: entry.returned ?? 0 }]
  })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('credit.add')}
      description={t('credit.intro')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!number.trim() || !reason.trim() || ready.length === 0}
          onClick={() =>
            save.mutate({ params: { id: bill.id }, body: { number, date, reason, lines: ready } })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('credit.number')}
            dir="ltr"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          <TextField
            type="date"
            label={t('bills.date')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <TextField label={t('credit.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
        {bill.lines.map((l) => {
          const item = buy.data?.ingredients.find((x) => x.id === l.ingredientId)
          const entry = lines[l.id] ?? { net: null, returned: null }
          const set = (change: Partial<typeof entry>) =>
            setLines((all) => ({ ...all, [l.id]: { ...entry, ...change } }))
          return (
            <fieldset key={l.id} className="grid gap-3 rounded-card border border-line p-3">
              <legend className="px-1 font-medium">{l.description}</legend>
              <MoneyField label={t('credit.amount')} value={entry.net} onChange={(net) => set({ net })} />
              {item && (
                <QtyField
                  label={t('credit.returned')}
                  value={entry.returned}
                  units={units(item)}
                  onChange={(returned) => set({ returned })}
                />
              )}
            </fieldset>
          )
        })}
      </div>
    </Dialog>
  )
}
