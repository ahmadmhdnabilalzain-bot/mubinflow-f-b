import { type EInvoiceRecord, type EInvoiceSettings, type Readiness, taxApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { callAll, useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  ShownOf,
  Table,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function EInvoicingPage() {
  const t = useT('tax')
  const [tab, setTab] = useState('ready')
  return (
    <>
      <PageHeader title={t('einvoice.title')} intro={t('einvoice.intro')} actions={<PrintButton />} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'ready', label: t('einvoice.tab_ready'), content: <Ready /> },
          { key: 'sent', label: t('einvoice.tab_sent'), content: <Sent /> },
          { key: 'incoming', label: t('einvoice.tab_incoming'), content: <Incoming /> },
        ]}
      />
    </>
  )
}

function Ready() {
  const query = useApi(taxApi.readiness, { live: ['tax'] })
  return <QueryView query={query}>{(data) => <ReadyView data={data} />}</QueryView>
}

function ReadyView({ data }: { data: Readiness }) {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const [form, setForm] = useState<EInvoiceSettings>(data.settings)
  const save = useAction(taxApi.saveEInvoiceSettings, {
    refreshes: [taxApi.readiness],
    onDone: () => toast('done', t('common:saved')),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ body: form })
  }
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card title={t('einvoice.dates')}>
        <div className="grid gap-3">
          <p>{t(`einvoice.group_${data.group}`, { sales: format.money(data.salesLast12MonthsFils) })}</p>
          <dl className="grid gap-1">
            <div className="flex justify-between gap-3">
              <dt>{t('einvoice.appoint_by')}</dt>
              <dd className="font-semibold">{format.date(data.appointBy)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{t('einvoice.live_by')}</dt>
              <dd className="font-semibold">{format.date(data.liveBy)}</dd>
            </div>
          </dl>
          <h3 className="mt-2 font-semibold">{t('einvoice.checklist')}</h3>
          <ul className="grid gap-2">
            {data.checks.map((check) => (
              <li key={check.key} className="flex items-start justify-between gap-3">
                <span>{t(`einvoice.check_${check.key}`)}</span>
                <Badge tone={check.ok ? 'good' : 'warn'}>
                  {t(check.ok ? 'einvoice.done' : 'einvoice.missing')}
                </Badge>
              </li>
            ))}
          </ul>
          {data.provider === 'test' && <p className="text-sm text-ink-soft">{t('einvoice.test_provider')}</p>}
        </div>
      </Card>
      <Card title={t('einvoice.settings')}>
        <form onSubmit={submit} className="grid gap-4">
          <Toggle
            label={t('einvoice.enabled')}
            hint={t('einvoice.enabled_hint')}
            checked={form.enabled}
            onChange={(enabled) => setForm({ ...form, enabled })}
          />
          <TextField
            label={t('einvoice.authority')}
            value={form.licenceAuthority ?? ''}
            onChange={(e) => setForm({ ...form, licenceAuthority: e.target.value || null })}
          />
          <SelectField
            label={t('einvoice.item_type')}
            hint={t('einvoice.item_type_hint')}
            value={form.itemType ?? ''}
            onChange={(e) =>
              setForm({ ...form, itemType: (e.target.value || null) as EInvoiceSettings['itemType'] })
            }
            options={[
              { value: '', label: t('charges.choose') },
              { value: 'G', label: t('einvoice.goods') },
              { value: 'S', label: t('einvoice.services') },
              { value: 'B', label: t('einvoice.both') },
            ]}
          />
          <TextField
            label={t('einvoice.item_code')}
            dir="ltr"
            value={form.itemCode ?? ''}
            onChange={(e) => setForm({ ...form, itemCode: e.target.value || null })}
          />
          {!data.checks.find((c) => c.key === 'trn')?.ok && (
            <TextField
              label={t('einvoice.tin')}
              dir="ltr"
              value={form.tin ?? ''}
              onChange={(e) => setForm({ ...form, tin: e.target.value || null })}
            />
          )}
          <TextField
            label={t('einvoice.iban')}
            hint={t('einvoice.iban_hint')}
            dir="ltr"
            value={form.iban ?? ''}
            onChange={(e) =>
              setForm({ ...form, iban: e.target.value.replace(/\s/g, '').toUpperCase() || null })
            }
          />
          <TextField
            label={t('einvoice.appointed_on')}
            type="date"
            value={form.providerAppointedOn ?? ''}
            onChange={(e) => setForm({ ...form, providerAppointedOn: e.target.value || null })}
            error={save.error ? errorText(save.error) : undefined}
          />
          <div>
            <Button type="submit" busy={save.isPending}>
              {t('common:save')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

const TONE = {
  incomplete: 'warn',
  waiting: 'info',
  sent: 'info',
  accepted: 'good',
  rejected: 'danger',
  failed: 'danger',
} as const

function Sent() {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const { lookup } = useI18n()
  const query = useApi(taxApi.listEInvoices, { query: { limit: 200 }, live: ['tax'] })
  const retry = useAction(taxApi.retryEInvoice, {
    refreshes: [taxApi.listEInvoices],
    onDone: (r) => toast('done', t(`einvoice.state_${r.state}`)),
  })
  const why = (r: EInvoiceRecord) =>
    r.problems.map((p) => lookup('tax', `einvoice.problem_${p.code}`) ?? p.detail ?? p.code).join(' ')
  return (
    <QueryView query={query}>
      {({ items, nextCursor }) =>
        items.length === 0 ? (
          <EmptyState title={t('einvoice.empty')} body={t('einvoice.empty_body')} />
        ) : (
          <div className="grid gap-3">
            <div>
              <ExportButton
                fileName={t('einvoice.title')}
                rows={items}
                all={() => callAll(taxApi.listEInvoices, {})}
                columns={[
                  { header: t('invoices.number'), value: (r) => r.number },
                  { header: t('invoices.buyer'), value: (r) => r.buyerName },
                  { header: t('invoices.total'), value: (r) => r.totalFils, kind: 'money' },
                  { header: t('invoices.state'), value: (r) => t(`einvoice.state_${r.state}`) },
                  { header: t('einvoice.why'), value: why },
                ]}
              />
            </div>
            {nextCursor && <p className="text-sm text-ink-soft">{t('einvoice.newest_only')}</p>}
            {retry.error && (
              <p role="alert" className="text-danger">
                {errorText(retry.error)}
              </p>
            )}
            <Table
              caption={t('einvoice.tab_sent')}
              rows={items}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'number',
                  header: t('invoices.number'),
                  cell: (r) => (
                    <span>
                      <span dir="ltr" className="block font-medium">
                        {r.number}
                      </span>
                      <span className="text-sm text-ink-soft">{r.buyerName}</span>
                    </span>
                  ),
                },
                {
                  key: 'state',
                  header: t('invoices.state'),
                  cell: (r) => (
                    <span className="grid justify-items-start gap-1">
                      <Badge tone={TONE[r.state]}>{t(`einvoice.state_${r.state}`)}</Badge>
                      {r.problems.length > 0 && <span className="text-sm">{why(r)}</span>}
                    </span>
                  ),
                },
                {
                  key: 'due',
                  header: t('einvoice.due_by'),
                  optional: true,
                  cell: (r) => format.date(r.dueBy),
                },
                {
                  key: 'total',
                  header: t('invoices.total'),
                  align: 'end',
                  optional: true,
                  cell: (r) => format.money(r.totalFils),
                },
                {
                  key: 'send',
                  header: '',
                  align: 'end',
                  cell: (r) =>
                    r.state === 'accepted' || r.state === 'sent' ? null : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => retry.mutate({ params: { id: r.id } })}
                      >
                        {t('einvoice.send_again')}
                      </Button>
                    ),
                },
              ]}
            />
          </div>
        )
      }
    </QueryView>
  )
}

function Incoming() {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const { can } = useSession()
  const query = useApi(taxApi.listIncoming, { live: ['tax'] })
  const check = useAction(taxApi.checkIncoming, {
    refreshes: [taxApi.listIncoming],
    onDone: (r) => toast('done', t('einvoice.received', { count: r.received })),
  })
  return (
    <div className="grid gap-3">
      <div>
        <Button variant="secondary" busy={check.isPending} onClick={() => check.mutate({})}>
          {t('einvoice.check_now')}
        </Button>
      </div>
      <Missing />
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('einvoice.incoming_empty')} body={t('einvoice.incoming_empty_body')} />
          ) : (
            <Table
              caption={t('einvoice.tab_incoming')}
              rows={items}
              rowKey={(i) => i.id}
              columns={[
                { key: 'supplier', header: t('einvoice.supplier'), cell: (i) => i.supplierName },
                {
                  key: 'number',
                  header: t('invoices.number'),
                  cell: (i) => <span dir="ltr">{i.number}</span>,
                },
                { key: 'date', header: t('invoices.date'), optional: true, cell: (i) => format.date(i.date) },
                {
                  key: 'vat',
                  header: t('invoices.vat'),
                  align: 'end',
                  optional: true,
                  cell: (i) => format.amount(i.vatFils),
                },
                {
                  key: 'total',
                  header: t('invoices.total'),
                  align: 'end',
                  cell: (i) => format.money(i.totalFils),
                },
                {
                  key: 'bill',
                  header: '',
                  align: 'end',
                  cell: (i) =>
                    i.status === 'used' ? (
                      <Badge tone="good">{t('einvoice.billed')}</Badge>
                    ) : can('purchasing.bills') ? (
                      <LinkButton variant="secondary" size="sm" to={`/purchasing/bills?einvoice=${i.id}`}>
                        {t('einvoice.make_bill')}
                      </LinkButton>
                    ) : null,
                },
              ]}
            />
          )
        }
      </QueryView>
    </div>
  )
}

/** Purchases whose VAT was claimed although the supplier's e-invoice never came: to be asked for. */
function Missing() {
  const t = useT('tax')
  const format = useFormat()
  const [limit, setLimit] = useState<number>()
  const missing = useApi(taxApi.missingEInvoices, {
    query: limit ? { limit } : {},
    live: ['tax'],
    keepPrevious: true,
  })
  if (!missing.data?.items.length) return null
  return (
    <section className="grid min-w-0 gap-2 rounded-card border border-line bg-surface p-4">
      <h2 className="font-semibold">{t('einvoice.no_supplier')}</h2>
      <p className="text-sm text-ink-soft">{t('einvoice.no_supplier_why')}</p>
      <Table
        caption={t('einvoice.no_supplier')}
        rows={missing.data.items}
        rowKey={(m) => `${m.supplier}:${m.number}:${m.date}`}
        columns={[
          { key: 'supplier', header: t('einvoice.supplier'), cell: (m) => m.supplier },
          {
            key: 'number',
            header: t('invoices.number'),
            cell: (m) => (
              <>
                <span className="block" dir="ltr">
                  {m.number}
                </span>
                <span className="block text-ink-soft text-sm">
                  {format.date(m.date)} ·{' '}
                  {t(m.certain ? 'einvoice.no_supplier_must' : 'einvoice.no_supplier_may')}
                </span>
              </>
            ),
          },
          { key: 'vat', header: t('invoices.vat'), align: 'end', cell: (m) => format.money(m.vatFils) },
        ]}
      />
      <ShownOf shown={missing.data.items.length} total={missing.data.total} onAll={() => setLimit(100_000)} />
    </section>
  )
}
