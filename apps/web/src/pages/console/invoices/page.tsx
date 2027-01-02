import { type InvoiceSummary, taxApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { InvoicePanel } from '@/features/tax/invoice-panel'
import { callAll, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
} from '@/shared/ui'

type Show = 'all' | 'company' | 'refunded'
const PAGE = 100

export default function InvoicesPage() {
  const t = useT('tax')
  const format = useFormat()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [cursors, setCursors] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const cursor = cursors.at(-1)
  const filtered = !!(from || to || search || show !== 'all')
  const wanted = {
    show,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  }
  const query = useApi(taxApi.listInvoices, {
    query: { ...wanted, limit: PAGE, ...(cursor ? { cursor } : {}) },
    live: ['tax'],
    keepPrevious: true,
  })
  const filter = (set: () => void) => {
    set()
    setCursors([])
  }
  const columns = [
    { header: t('invoices.number'), value: (i: InvoiceSummary) => i.number },
    { header: t('invoices.date'), value: (i: InvoiceSummary) => i.businessDay, kind: 'date' as const },
    { header: t('invoices.buyer'), value: (i: InvoiceSummary) => i.buyerName },
    { header: t('invoices.net'), value: (i: InvoiceSummary) => i.netFils, kind: 'money' as const },
    {
      header: t('invoices.service'),
      value: (i: InvoiceSummary) => i.serviceChargeFils,
      kind: 'money' as const,
    },
    {
      header: t('invoices.fee'),
      value: (i: InvoiceSummary) => i.municipalityFeeFils,
      kind: 'money' as const,
    },
    { header: t('invoices.rounding'), value: (i: InvoiceSummary) => i.roundingFils, kind: 'money' as const },
    { header: t('invoices.vat'), value: (i: InvoiceSummary) => i.vatFils, kind: 'money' as const },
    { header: t('invoices.total'), value: (i: InvoiceSummary) => i.totalFils, kind: 'money' as const },
    { header: t('invoices.refunded'), value: (i: InvoiceSummary) => i.creditedFils, kind: 'money' as const },
  ]
  return (
    <>
      <PageHeader
        title={t('invoices.title')}
        intro={t('invoices.intro')}
        actions={
          <>
            <ExportButton
              fileName={t('invoices.title')}
              columns={columns}
              rows={query.data?.items ?? []}
              all={() => callAll(taxApi.listInvoices, wanted)}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-no-print>
        <TextField
          label={t('invoices.search')}
          type="search"
          value={search}
          onChange={(e) => filter(() => setSearch(e.target.value))}
        />
        <TextField
          label={t('from')}
          type="date"
          value={from}
          onChange={(e) => filter(() => setFrom(e.target.value))}
        />
        <TextField
          label={t('to')}
          type="date"
          value={to}
          onChange={(e) => filter(() => setTo(e.target.value))}
        />
        <SelectField
          label={t('invoices.show')}
          value={show}
          onChange={(e) => filter(() => setShow(e.target.value as Show))}
          options={(['all', 'company', 'refunded'] as const).map((v) => ({
            value: v,
            label: t(`invoices.show_${v}`),
          }))}
        />
      </div>
      <QueryView query={query}>
        {({ items, nextCursor, count, salesFils }) =>
          items.length === 0 ? (
            <EmptyState
              title={t(filtered ? 'invoices.none_found' : 'invoices.empty')}
              {...(filtered ? {} : { body: t('invoices.empty_body') })}
            />
          ) : (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                <Stat label={t('invoices.found_total')} value={format.money(salesFils)} />
                <Stat label={t('invoices.found_count')} value={format.number(count)} />
              </div>
              <Table
                caption={t('invoices.title')}
                rows={items}
                rowKey={(i) => i.id}
                onOpen={(i) => setOpen(i.id)}
                columns={[
                  {
                    key: 'number',
                    header: t('invoices.number'),
                    cell: (i) => <span dir="ltr">{i.number}</span>,
                  },
                  { key: 'date', header: t('invoices.date'), cell: (i) => format.dateTime(i.issuedAt) },
                  {
                    key: 'buyer',
                    header: t('invoices.buyer'),
                    optional: true,
                    cell: (i) => i.buyerName ?? i.tableName ?? '',
                  },
                  {
                    key: 'state',
                    header: t('invoices.state'),
                    optional: true,
                    cell: (i) => (
                      <span className="flex flex-wrap gap-1">
                        {i.creditedFils > 0 && (
                          <Badge tone="warn">
                            {t(
                              i.creditedFils >= i.totalFils
                                ? 'invoices.fully_refunded'
                                : 'invoices.partly_refunded',
                            )}
                          </Badge>
                        )}
                        {i.einvoice && (
                          <Badge tone={i.einvoice === 'accepted' ? 'good' : 'info'}>
                            {t(`einvoice.state_${i.einvoice}`)}
                          </Badge>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: 'total',
                    header: t('invoices.total'),
                    align: 'end',
                    cell: (i) => format.money(i.totalFils),
                  },
                ]}
              />
              <div className="mt-3 flex justify-end gap-2" data-no-print>
                {cursors.length > 0 && (
                  <Button variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}>
                    {t('invoices.newer')}
                  </Button>
                )}
                {nextCursor && (
                  <Button variant="secondary" onClick={() => setCursors([...cursors, nextCursor])}>
                    {t('invoices.older')}
                  </Button>
                )}
              </div>
            </>
          )
        }
      </QueryView>
      {open && <InvoicePanel id={open} onClose={() => setOpen(null)} />}
    </>
  )
}
