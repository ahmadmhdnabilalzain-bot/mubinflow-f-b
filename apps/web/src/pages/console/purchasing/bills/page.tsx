import {
  type BillDetail,
  EXPENSE_ACCOUNTS,
  purchasingApi,
  type Receipt,
  type ResponseOf,
  type SupplierBill,
} from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useSupplierName } from '@/entities/supplier'
import { parseMoney } from '@/features/purchasing/lines'
import { QtyField, useUnits } from '@/features/stock/units'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  IconButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  Toggle,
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
  const [search, setSearch] = useSearchParams()
  // Opened from a received e-invoice.
  const einvoiceId = search.get('einvoice')
  const draft = useApi(purchasingApi.billDraft, {
    params: { id: einvoiceId ?? '' },
    enabled: einvoiceId !== null,
  })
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
            {can('purchasing.bills') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('bills.add')}
              </Button>
            )}
          </>
        }
      />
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
      {adding && <NewBill onClose={() => setAdding(false)} />}
      {draft.data && <NewBill draft={draft.data} onClose={() => setSearch({}, { replace: true })} />}
      {open && <OneBill id={open} onClose={() => setOpen(null)} />}
    </>
  )
}

interface Line {
  key: string
  account: (typeof EXPENSE_ACCOUNTS)[number]
  description: string
  ingredientId: string
  qty: number | null
  net: string
  vat: string
  /** The VAT was typed, so it is no longer worked out from the amount. */
  vatTyped: boolean
  claimVat: boolean
  receiptLineId: string | null
}
const blank = (): Line => ({
  key: newId(),
  account: 'stock',
  description: '',
  ingredientId: '',
  qty: null,
  net: '',
  vat: '',
  vatTyped: false,
  claimVat: true,
  receiptLineId: null,
})
/** 5% of the amount, as a starting point that can be changed to what the bill says. */
const vatOf = (net: string) => {
  const fils = parseMoney(net)
  return fils === null ? '' : (Math.round(fils * 0.05) / 100).toFixed(2)
}

type Draft = ResponseOf<typeof purchasingApi.billDraft>

const fromDraft = (draft: Draft): Line[] =>
  draft.lines.map((l) => ({
    ...blank(),
    account: 'other',
    description: l.description,
    net: (l.netFils / 100).toFixed(2),
    vat: (l.vatFils / 100).toFixed(2),
    vatTyped: true,
  }))

function NewBill({ onClose, draft }: { onClose: () => void; draft?: Draft }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const buy = useApi(purchasingApi.ingredients)
  const receipts = useApi(purchasingApi.receipts)
  const [supplierId, setSupplier] = useState(draft?.supplierId ?? '')
  const [number, setNumber] = useState(draft?.number ?? '')
  const [date, setDate] = useState(() => draft?.date ?? localDate(new Date()))
  const [file, setFile] = useState<File | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [receiveNow, setReceiveNow] = useState(false)
  const [lines, setLines] = useState<Line[]>(() => (draft ? fromDraft(draft) : [blank()]))
  const save = useAction(purchasingApi.postBill, {
    refreshes: [purchasingApi.bills, purchasingApi.receipts],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const waiting = (receipts.data ?? []).filter((r) => r.supplierId === supplierId && !r.billed)
  const set = (key: string, change: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const toggle = (receipt: Receipt, on: boolean) => {
    setChosen((c) => (on ? [...c, receipt.id] : c.filter((x) => x !== receipt.id)))
    const ids = new Set(receipt.lines.map((l) => l.id))
    setLines((all) => {
      const rest = all.filter(
        (l) => !(l.receiptLineId && ids.has(l.receiptLineId)) && (l.description || l.net || l.ingredientId),
      )
      if (!on) return rest.length ? rest : [blank()]
      return [
        ...rest,
        ...receipt.lines
          .filter((l) => l.packs > 0)
          .map((l) => {
            const net = (l.valueFils / 100).toFixed(2)
            return {
              ...blank(),
              receiptLineId: l.id,
              ingredientId: l.ingredientId,
              description: l.ingredientName,
              qty: Math.round((l.packQty * l.packs) / 1_000),
              net,
              vat: vatOf(net),
            }
          }),
      ]
    })
  }
  const ready = lines.flatMap((l) => {
    const netFils = parseMoney(l.net)
    const vatFils = parseMoney(l.vat || '0')
    const item = buy.data?.ingredients.find((x) => x.id === l.ingredientId)
    const description = l.description.trim() || item?.name || ''
    if (netFils === null || vatFils === null || !description) return []
    if (l.account === 'stock' && (!l.ingredientId || !l.qty)) return []
    return [
      {
        account: l.account,
        description,
        ingredientId: l.account === 'stock' ? l.ingredientId : null,
        qty: l.account === 'stock' ? l.qty : null,
        netFils,
        vatFils,
        claimVat: l.claimVat,
        receiptLineId: l.receiptLineId,
      },
    ]
  })
  const total = ready.reduce((s, l) => s + l.netFils + l.vatFils, 0)
  const submit = async () => {
    let fileId: string | null = null
    if (file) fileId = (await uploadFile(file, { origin: 'document' })).id
    save.mutate({
      body: {
        supplierId,
        number,
        date,
        fileId,
        receiveNow,
        lines: ready,
        einvoiceId: draft?.einvoiceId ?? null,
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t(draft ? 'bills.from_einvoice_title' : 'bills.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!supplierId || !number.trim() || ready.length === 0 || ready.length !== lines.length}
          onClick={submit}
        >
          {t('bills.save', { amount: format.money(total) })}
        </Button>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {draft && (
          <p className="rounded-card bg-info-soft p-3">
            {t('bills.from_einvoice', { name: draft.supplierName, total: format.money(draft.totalFils) })}
            {draft.supplierId ? '' : ` ${t('bills.choose_supplier', { trn: draft.supplierTrn ?? '' })}`}
          </p>
        )}
        <SelectField
          label={t('suppliers.one')}
          value={supplierId}
          onChange={(e) => {
            setSupplier(e.target.value)
            setChosen([])
            if (!draft) setLines([blank()])
          }}
          placeholder={t('choose')}
          options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: name(s) }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('bills.number')}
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
        <label className="grid gap-1.5 text-sm font-medium">
          {t('bills.file')}
          <input
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        {waiting.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-medium">{t('bills.deliveries')}</legend>
            {waiting.map((r) => (
              <label key={r.id} className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={chosen.includes(r.id)}
                  onChange={(e) => toggle(r, e.target.checked)}
                />
                <span>
                  {t('bills.delivery', {
                    date: format.date(r.receivedOn),
                    amount: format.money(r.valueFils),
                  })}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {lines.map((line) => {
          const item = buy.data?.ingredients.find((x) => x.id === line.ingredientId)
          return (
            <fieldset key={line.key} className="grid gap-3 rounded-card border border-line p-3">
              <legend className="sr-only">{line.description || t('bills.line')}</legend>
              <div className="flex items-end gap-2">
                <SelectField
                  className="flex-1"
                  label={t('bills.account')}
                  value={line.account}
                  disabled={line.receiptLineId !== null}
                  onChange={(e) => set(line.key, { account: e.target.value as Line['account'] })}
                  options={EXPENSE_ACCOUNTS.map((a) => ({ value: a, label: t(`account.${a}`) }))}
                />
                <IconButton
                  label={t('common:delete')}
                  disabled={lines.length === 1}
                  onClick={() => setLines(lines.filter((l) => l.key !== line.key))}
                >
                  <Trash2 className="size-4.5" aria-hidden />
                </IconButton>
              </div>
              {line.account === 'stock' ? (
                <>
                  <SelectField
                    label={t('ingredient')}
                    value={line.ingredientId}
                    disabled={line.receiptLineId !== null}
                    onChange={(e) => set(line.key, { ingredientId: e.target.value, qty: null })}
                    placeholder={t('choose')}
                    options={(buy.data?.ingredients ?? []).map((x) => ({ value: x.id, label: name(x) }))}
                  />
                  {item && (
                    <QtyField
                      key={line.ingredientId}
                      label={t('bills.qty')}
                      value={line.qty}
                      units={units(item)}
                      onChange={(qty) => set(line.key, { qty })}
                    />
                  )}
                </>
              ) : (
                <TextField
                  label={t('bills.description')}
                  value={line.description}
                  onChange={(e) => set(line.key, { description: e.target.value })}
                />
              )}
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label={t('bills.net')}
                  inputMode="decimal"
                  dir="ltr"
                  value={line.net}
                  onChange={(e) =>
                    set(line.key, {
                      net: e.target.value,
                      ...(line.vatTyped ? {} : { vat: vatOf(e.target.value) }),
                    })
                  }
                />
                <TextField
                  label={t('bills.vat')}
                  inputMode="decimal"
                  dir="ltr"
                  value={line.vat}
                  onChange={(e) => set(line.key, { vat: e.target.value, vatTyped: true })}
                />
              </div>
              <Toggle
                label={t('bills.claim_line')}
                checked={line.claimVat}
                onChange={(claimVat) => set(line.key, { claimVat })}
              />
            </fieldset>
          )
        })}
        <Button
          variant="quiet"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setLines([...lines, blank()])}
        >
          {t('add_line')}
        </Button>
        {lines.some((l) => l.account === 'stock' && !l.receiptLineId) && (
          <Toggle
            label={t('bills.receive_now')}
            hint={t('bills.receive_now_hint')}
            checked={receiveNow}
            onChange={setReceiveNow}
          />
        )}
      </div>
    </Dialog>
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
