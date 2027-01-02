import {
  ledgerApi,
  taxApi,
  type VatBox,
  type VatDocument,
  type VatHealth,
  type VatPeriod,
  type VatReturn,
} from '@mubinflow/contracts'
import { type Fils, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { EntitySelect, useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { BetweenCompanies, TaxGroupCard } from '@/features/tax/companies'
import { downloadText } from '@/features/tax/download'
import { FreeGoods } from '@/features/tax/free-goods'
import { RecordsKept } from '@/features/tax/records'
import { call, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  ExportButton,
  LinkButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { PaperHead } from '@/widgets/paper-head'

export default function VatPage() {
  const t = useT('tax')
  const due = useApi(taxApi.vatPeriod, { live: ['tax'] })
  return (
    <>
      <PageHeader title={t('vat.title')} intro={t('vat.intro')} actions={<PrintButton />} />
      <QueryView query={due}>
        {(filing) => <Period key={`${filing.from}:${filing.to}`} filing={filing} />}
      </QueryView>
    </>
  )
}

/** Opens on the period waiting to be filed. The dates can be changed to match the certificate. */
function Period({ filing }: { filing: VatPeriod }) {
  const t = useT('tax')
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const [period, setPeriod] = useState({ from: filing.from, to: filing.to })
  const [entityId, setEntityId] = useState('')
  const { several, entities } = useLegalEntities()
  const chosen = entityId || entities[0]?.id
  const query = useApi(taxApi.vatReturn, {
    query: { ...period, ...(several && chosen ? { entityId: chosen } : {}) },
    live: ['tax'],
    keepPrevious: true,
  })
  const save = useAction(taxApi.saveVatPeriod, {
    refreshes: [taxApi.vatPeriod],
    onDone: () => toast('done', t('common:saved')),
  })
  const change = (next: Partial<VatPeriod>) =>
    save.mutate(
      { body: { months: filing.months, firstMonth: filing.firstMonth, ...next } },
      { onError: (err) => toast('error', errorText(err)) },
    )
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:w-1/2" data-no-print>
        {can('tax.file_returns') && (
          <SelectField
            label={t('vat.filed_every')}
            value={filing.months === 1 ? 'month' : `quarter${filing.firstMonth}`}
            onChange={(e) =>
              change(
                e.target.value === 'month'
                  ? { months: 1 }
                  : { months: 3, firstMonth: Number(e.target.value.slice(-1)) },
              )
            }
            options={['month', 'quarter1', 'quarter2', 'quarter3'].map((v) => ({
              value: v,
              label: t(`vat.every_${v}` as 'vat.every_month'),
            }))}
          />
        )}
        <TextField
          label={t('from')}
          type="date"
          value={period.from}
          onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })}
        />
        <TextField
          label={t('to')}
          type="date"
          value={period.to}
          onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })}
        />
        <EntitySelect value={chosen ?? ''} onChange={setEntityId} />
      </div>
      <Health />
      <QueryView query={query}>{(data) => <Return data={data} />}</QueryView>
      <div className="mt-6" data-no-print>
        <RecordsKept periodTo={period.to} />
      </div>
      <div className="mt-6">
        <FreeGoods entityId={several ? chosen : undefined} />
      </div>
      {several && (
        <div className="mt-6 grid gap-4" data-no-print>
          <TaxGroupCard />
          <BetweenCompanies />
        </div>
      )}
    </>
  )
}

/** What an auditor would ask about, while it can still be put right. */
function Health() {
  const t = useT('tax')
  const format = useFormat()
  const health = useApi(taxApi.vatHealth, { live: ['tax', 'ledger'] })
  const findings = health.data?.findings ?? []
  if (!health.data) return null
  return (
    <div className="mb-4" data-no-print>
      <Card title={t('vat.health')}>
        {findings.length === 0 ? (
          <p className="text-ink-soft">{t('vat.health_fine', { date: format.date(health.data.from) })}</p>
        ) : (
          <ul className="divide-y divide-line">
            {findings.map((f) => (
              <li key={f.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {t(`vat.find_${f.code}`, {
                    count: f.count,
                    amount: format.money(f.vatFils),
                    date: f.date ? format.date(f.date) : '',
                  })}
                </span>
                {WHERE[f.code] && (
                  <LinkButton variant="quiet" size="sm" to={WHERE[f.code] as string}>
                    {t('vat.health_open')}
                  </LinkButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

const WHERE: Partial<Record<VatHealth['findings'][number]['code'], string>> = {
  supplier_without_trn: '/purchasing/suppliers',
  expense_without_paper: '/money/expenses',
  cash_over_limit: '/money/expenses',
  einvoices_not_sent: '/money/e-invoicing',
}

/** The money of a filed return: recorded once, so that the books stop showing the VAT as owed. */
function Payment({ data, net }: { data: VatReturn; net: number }) {
  const t = useT('tax')
  const { can } = useSession()
  const has = useHasFeature()
  if (!has('accounting') || !can('ledger.view')) return null
  return <PaymentOfBooks data={data} net={net} mayRecord={can('ledger.manage')} label={t('vat.payment')} />
}

function PaymentOfBooks({
  data,
  net,
  mayRecord,
  label,
}: {
  data: VatReturn
  net: number
  mayRecord: boolean
  label: string
}) {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const { me } = useSession()
  const payments = useApi(ledgerApi.vatPayments, { live: ['ledger'] })
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(() => localDate(new Date()))
  const [amount, setAmount] = useState<Fils | null>(Math.abs(net) as Fils)
  const record = useAction(ledgerApi.recordVatPayment, {
    refreshes: [ledgerApi.vatPayments],
    onDone: () => {
      setOpen(false)
      toast('done', t('common:saved'))
    },
  })
  // The company itself goes unnamed, as on its documents.
  const entityId = data.business && data.business.id !== me.company.id ? data.business.id : undefined
  const done = payments.data?.find((p) => p.periodTo === data.to && (p.entityId ?? undefined) === entityId)
  if (!payments.data) return null
  if (done) {
    return (
      <p role="status" className="mb-4">
        {t(done.amountFils >= 0 ? 'vat.paid_on' : 'vat.refunded_on', {
          date: format.date(done.date),
          amount: format.money(Math.abs(done.amountFils)),
        })}
      </p>
    )
  }
  if (!mayRecord || net === 0) return null
  const claimedFils = data.boxes.find((b) => b.box === '13')?.vatFils ?? 0
  return (
    <div className="mb-4" data-no-print>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(false)}
          title={label}
          description={t(net >= 0 ? 'vat.payment_body' : 'vat.refund_body')}
          footer={
            <Button
              busy={record.isPending}
              disabled={amount === null}
              onClick={() =>
                record.mutate(
                  {
                    body: {
                      periodTo: data.to,
                      entityId,
                      date,
                      amountFils: net >= 0 ? (amount ?? 0) : -(amount ?? 0),
                      claimedFils,
                    },
                  },
                  { onError: (err) => toast('error', errorText(err)) },
                )
              }
            >
              {label}
            </Button>
          }
        >
          <TextField
            label={t('vat.payment_date')}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <MoneyField label={t('vat.payment_amount')} value={amount} onChange={setAmount} />
        </Dialog>
      )}
    </div>
  )
}

function Return({ data }: { data: VatReturn }) {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const { can } = useSession()
  const { entities, nameOf } = useLegalEntities()
  const [box, setBox] = useState<VatBox | null>(null)
  const [filing, setFiling] = useState(false)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useAction(taxApi.fileVatReturn, {
    refreshes: [taxApi.vatReturn],
    onDone: () => {
      setFiling(false)
      toast('done', t('vat.filed_done'))
    },
  })
  const net = data.boxes.find((b) => b.box === '14')?.vatFils ?? 0
  const audit = async () => {
    setBusy(true)
    try {
      const result = await call(taxApi.auditFile, {
        query: { from: data.from, to: data.to, ...(data.business ? { entityId: data.business.id } : {}) },
      })
      downloadText(result.fileName, result.content)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const documentColumns = [
    { header: t('vat.box'), value: (d: VatDocument) => d.box },
    { header: t('invoices.number'), value: (d: VatDocument) => d.number },
    { header: t('invoices.date'), value: (d: VatDocument) => d.date, kind: 'date' as const },
    { header: t('vat.party'), value: (d: VatDocument) => d.party },
    { header: t('vat.amount'), value: (d: VatDocument) => d.amountFils, kind: 'money' as const },
    { header: t('invoices.vat'), value: (d: VatDocument) => d.vatFils, kind: 'money' as const },
  ]
  const late = new Set(data.documents.filter((d) => d.late).map((d) => d.sourceId)).size
  const shown = data.documents.filter((d) => d.box === box)
  return (
    <>
      <PaperHead business={data.business} period={data} />
      {data.business && (
        <p className="mb-3 font-semibold">
          {data.business.grouped
            ? t('vat.for_group', { trn: data.business.trn ?? '' })
            : t('vat.for', {
                name: nameOf(
                  entities.find((e) => e.id === data.business?.id) ?? {
                    name: data.business.name,
                    nameAr: null,
                  },
                ),
                trn: data.business.trn ?? '—',
              })}
        </p>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Stat
          label={t(net >= 0 ? 'vat.to_pay' : 'vat.to_get_back')}
          value={format.money(Math.abs(net))}
          note={t('vat.due_on', { date: format.date(data.dueOn) })}
        />
        <Stat
          label={t('vat.status')}
          value={data.filed ? t('vat.filed') : t('vat.not_filed')}
          {...(data.filed
            ? { note: `${format.date(data.filed.at)} ${data.filed.reference ?? ''}` }
            : { note: t('vat.portal') })}
        />
      </div>
      {!data.filed && late > 0 && (
        <p role="status" className="mb-4 rounded-card border border-line bg-surface p-3">
          <Badge tone="warn">{t('vat.late_included', { count: late })}</Badge>
        </p>
      )}
      {(data.arrivedAfterFiling ?? 0) > 0 && (
        <p role="status" className="mb-4 rounded-card border border-line bg-surface p-3">
          <Badge tone="warn">{t('vat.arrived_after', { count: data.arrivedAfterFiling ?? 0 })}</Badge>
        </p>
      )}
      {data.filed && <Payment data={data} net={net} />}
      <div className="mb-4 flex flex-wrap gap-2" data-no-print>
        <ExportButton
          fileName={`vat-${data.business?.trn ?? ''}-${data.from}-${data.to}`.replace('--', '-')}
          columns={documentColumns}
          rows={data.documents}
        />
        {can('tax.file_returns') && (
          <>
            <Button variant="secondary" busy={busy} onClick={audit}>
              {t('vat.audit_file')}
            </Button>
            {!data.filed && <Button onClick={() => setFiling(true)}>{t('vat.file')}</Button>}
          </>
        )}
      </div>
      <Table
        caption={t('vat.title')}
        rows={data.boxes}
        rowKey={(b) => b.box}
        onOpen={(b) => setBox(b.box)}
        columns={[
          {
            key: 'box',
            header: t('vat.box'),
            cell: (b) => (
              <span>
                <span className="me-2 font-semibold">
                  <bdi dir="ltr">{b.box}</bdi>
                </span>
                {t(`vat.box_${b.box}`)}
                {b.adjustmentFils !== 0 && (
                  <span className="ms-2">
                    <Badge tone="warn">{t('vat.has_late')}</Badge>
                  </span>
                )}
              </span>
            ),
          },
          { key: 'amount', header: t('vat.amount'), align: 'end', cell: (b) => format.amount(b.amountFils) },
          { key: 'vat', header: t('invoices.vat'), align: 'end', cell: (b) => format.amount(b.vatFils) },
        ]}
      />
      <div className="mt-3 grid gap-2 text-sm text-ink-soft">
        <p>{t('vat.note')}</p>
        <ul className="list-disc ps-5">
          <li>{t('vat.ask_tourists')}</li>
          <li>{t('vat.ask_margin')}</li>
        </ul>
      </div>
      {box && (
        <Dialog open onClose={() => setBox(null)} kind="panel" title={`${box} ${t(`vat.box_${box}`)}`}>
          {shown.length === 0 ? (
            <p className="text-ink-soft">{t('vat.no_documents')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {shown.map((d) => (
                <li key={`${d.sourceType}:${d.sourceId}`} className="grid gap-1 py-3">
                  <span className="flex justify-between gap-3">
                    <span>
                      {t(`vat.source_${d.sourceType}`)} <span dir="ltr">{d.number}</span>
                    </span>
                    <span className="num">{format.money(d.amountFils)}</span>
                  </span>
                  <span className="flex justify-between gap-3 text-sm text-ink-soft">
                    <span>
                      {format.date(d.date)} {d.party}
                    </span>
                    <span className="num">
                      {t('invoices.vat')} {format.amount(d.vatFils)}
                    </span>
                  </span>
                  {d.late && <Badge tone="warn">{t('vat.late')}</Badge>}
                  {d.blockedCash && <Badge tone="warn">{t('vat.blocked_cash')}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
      {filing && (
        <Dialog
          open
          onClose={() => setFiling(false)}
          title={t('vat.file_title')}
          description={t('vat.file_body')}
          footer={
            <Button
              busy={file.isPending}
              onClick={() =>
                file.mutate({
                  body: {
                    from: data.from,
                    to: data.to,
                    reference: reference || null,
                    entityId: data.business?.id ?? null,
                  },
                })
              }
            >
              {t('vat.file')}
            </Button>
          }
        >
          <TextField
            label={t('vat.reference')}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            error={file.error ? errorText(file.error) : undefined}
          />
        </Dialog>
      )}
    </>
  )
}
