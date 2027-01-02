import { type Buyer, EMIRATES, type InvoiceDetail, paymentsApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [taxApi.listInvoices, taxApi.getInvoice]
const LINK =
  'inline-flex h-11 items-center justify-center rounded-control border border-line bg-surface px-4 font-medium hover:bg-sunken'

export function InvoicePanel({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('tax')
  const query = useApi(taxApi.getInvoice, { params: { id }, live: ['tax'] })
  return (
    <Dialog open onClose={onClose} kind="panel" title={query.data?.invoice.number ?? t('invoices.one')}>
      <QueryView query={query}>{(detail) => <Detail detail={detail} />}</QueryView>
    </Dialog>
  )
}

function Detail({ detail }: { detail: InvoiceDetail }) {
  const t = useT('tax')
  const format = useFormat()
  const name = useLocalName()
  const { can } = useSession()
  const [step, setStep] = useState<'refund' | 'buyer' | null>(null)
  const { invoice } = detail
  const left = Object.values(detail.left).some((q) => q > 0)
  const row = (label: string, fils: number, strong = false) => (
    <div className={strong ? 'flex justify-between font-semibold' : 'flex justify-between'}>
      <dt>{label}</dt>
      <dd className="num">{format.money(fils)}</dd>
    </div>
  )
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2 text-ink-soft">
        <span>{format.dateTime(invoice.issuedAt)}</span>
        <Badge>{t(`invoices.kind_${invoice.kind}`)}</Badge>
        {detail.einvoice && <Badge tone="info">{t(`einvoice.state_${detail.einvoice}`)}</Badge>}
      </div>
      {invoice.buyer && (
        <p>
          <span className="block font-medium">{name(invoice.buyer)}</span>
          {invoice.buyer.trn && <span dir="ltr">TRN {invoice.buyer.trn}</span>}
        </p>
      )}
      {detail.replacedByNumber && <p>{t('invoices.replaced_by', { number: detail.replacedByNumber })}</p>}
      <ul className="divide-y divide-line border-y border-line">
        {invoice.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-3 py-2">
            <span>
              {line.soldBy === 'weight' ? format.qty(line.qty, 'g') : `${format.number(line.qty / 1000)} ×`}{' '}
              {name(line)}
            </span>
            <span className="num">{format.money(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid gap-1">
        {row(t('invoices.net'), invoice.totals.netFils)}
        {invoice.totals.serviceChargeFils !== 0 &&
          row(t('doc.service_charge'), invoice.totals.serviceChargeFils)}
        {invoice.totals.municipalityFeeFils !== 0 && row(t('doc.fee'), invoice.totals.municipalityFeeFils)}
        {row(t('invoices.vat'), invoice.totals.vatFils)}
        {row(t('invoices.total'), invoice.totals.totalFils, true)}
      </dl>
      {detail.creditNotes.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">{t('invoices.credit_notes')}</h3>
          <ul className="grid gap-2">
            {detail.creditNotes.map((note) => (
              <li key={note.id} className="flex flex-wrap justify-between gap-2">
                <a
                  className="underline"
                  href={`/print/credit-note/${note.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span dir="ltr">{note.number}</span>
                </a>
                <span>{note.reason}</span>
                <span className="num">{format.money(note.totals.totalFils)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <a className={LINK} href={`/print/invoice/${invoice.id}?size=a4`} target="_blank" rel="noreferrer">
          {t('invoices.print_a4')}
        </a>
        <a className={LINK} href={`/print/invoice/${invoice.id}?size=80`} target="_blank" rel="noreferrer">
          {t('invoices.print_80')}
        </a>
        {left && can('tax.issue_credit_notes') && !detail.replacedByNumber && (
          <>
            <Button variant="secondary" onClick={() => setStep('refund')}>
              {t('refund.open')}
            </Button>
            {detail.creditNotes.length === 0 && invoice.kind !== 'receipt' && (
              <Button variant="secondary" onClick={() => setStep('buyer')}>
                {t(invoice.buyer ? 'buyer.correct' : 'buyer.company_invoice')}
              </Button>
            )}
          </>
        )}
      </div>
      {step === 'refund' && <Refund detail={detail} onClose={() => setStep(null)} />}
      {step === 'buyer' && <Reissue detail={detail} onClose={() => setStep(null)} />}
    </div>
  )
}

function Refund({ detail, onClose }: { detail: InvoiceDetail; onClose: () => void }) {
  const t = useT('tax')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('tax')
  const lines = detail.invoice.lines.filter((l) => (detail.left[l.lineId] ?? 0) > 0)
  const [chosen, setChosen] = useState<string[]>(lines.map((l) => l.lineId))
  const [reason, setReason] = useState('')
  const [refundId] = useState(newId)
  const refund = useAction(paymentsApi.creditInvoice, {
    refreshes: [...REFRESH, paymentsApi.owedRefunds],
    onDone: (note) => {
      const values = { number: note.number, amount: format.money(note.owedFils) }
      toast('done', t(note.owedFils > 0 ? 'refund.done_owed' : 'refund.done', values))
      onClose()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    refund.mutate({
      params: { id: detail.invoice.id },
      body: {
        refundId,
        reason: reason.trim(),
        lines: chosen.length === lines.length ? null : chosen.map((lineId) => ({ lineId })),
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('refund.title', { number: detail.invoice.number })}
      description={t('refund.body')}
      footer={
        <Button
          type="submit"
          form="refund"
          variant="danger"
          busy={refund.isPending}
          disabled={chosen.length === 0 || reason.trim().length < 2}
        >
          {t('refund.action')}
        </Button>
      }
    >
      <form id="refund" onSubmit={submit} className="grid gap-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('refund.what')}</legend>
          {lines.map((line) => (
            <CheckboxField
              key={line.lineId}
              label={`${format.number((detail.left[line.lineId] ?? 0) / 1000)} × ${name(line)}`}
              checked={chosen.includes(line.lineId)}
              onChange={(on) =>
                setChosen(on ? [...chosen, line.lineId] : chosen.filter((c) => c !== line.lineId))
              }
            />
          ))}
        </fieldset>
        <TextField
          label={t('refund.reason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={refund.error ? errorText(refund.error) : undefined}
        />
      </form>
    </Dialog>
  )
}

function Reissue({ detail, onClose }: { detail: InvoiceDetail; onClose: () => void }) {
  const t = useT('tax')
  const toast = useToast()
  const errorText = useErrorText('tax')
  const before = detail.invoice.buyer
  const [buyer, setBuyer] = useState({
    name: before?.name ?? '',
    trn: before?.trn ?? '',
    address: before?.address ?? '',
    email: before?.email ?? '',
    emirate: before?.emirate ?? '',
    licence: before?.tradeLicenceNo ?? '',
    licence_authority: before?.licenceAuthority ?? '',
  })
  const save = useAction(taxApi.reissueInvoice, {
    refreshes: REFRESH,
    onDone: (invoice) => {
      toast('done', t('buyer.done', { number: invoice.number }))
      onClose()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body: Buyer = {
      name: buyer.name,
      trn: buyer.trn || null,
      address: buyer.address || null,
      email: buyer.email || null,
      // E-invoices cannot be built without it.
      emirate: buyer.emirate || null,
      tradeLicenceNo: buyer.licence || null,
      licenceAuthority: buyer.licence_authority || null,
    }
    save.mutate({ params: { id: detail.invoice.id }, body: { buyer: body } })
  }
  const field = (key: keyof typeof buyer, extra: object = {}) => (
    <TextField
      label={t(`buyer.${key}`)}
      value={buyer[key]}
      onChange={(e) => setBuyer({ ...buyer, [key]: e.target.value })}
      {...extra}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(before ? 'buyer.correct' : 'buyer.company_invoice')}
      description={t('buyer.body')}
      footer={
        <Button type="submit" form="buyer" busy={save.isPending} disabled={!buyer.name.trim()}>
          {t('buyer.action')}
        </Button>
      }
    >
      <form id="buyer" onSubmit={submit} className="grid gap-4">
        {detail.late && <p className="rounded-control bg-warn-soft p-3 text-warn">{t('buyer.late')}</p>}
        {field('name', { error: save.error ? errorText(save.error) : undefined })}
        {field('trn', { inputMode: 'numeric', dir: 'ltr', hint: t('buyer.trn_hint') })}
        {field('address')}
        <SelectField
          label={t('buyer.emirate')}
          value={buyer.emirate}
          onChange={(e) => setBuyer({ ...buyer, emirate: e.target.value })}
          options={[
            { value: '', label: t('buyer.emirate_none') },
            ...EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) })),
          ]}
        />
        {field('email', { type: 'email', dir: 'ltr' })}
        {!buyer.trn && (
          <>
            {field('licence', { dir: 'ltr', hint: t('buyer.licence_hint') })}
            {field('licence_authority')}
          </>
        )}
      </form>
    </Dialog>
  )
}
