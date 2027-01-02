import { EXPENSE_ACCOUNTS, purchasingApi, type Receipt, type ResponseOf } from '@mubinflow/contracts'
import { localDate, newId, type PrintedTotals, totalsGap } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { parseMoney } from '@/features/purchasing/lines'
import { QtyField, useUnits } from '@/features/stock/units'
import { uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, IconButton, SelectField, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'
import { PriceWarning } from './price-warning.tsx'

const WRITE_OFF_YEARS = [1, 3, 5, 10] as const

export interface BillFormLine {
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
  /** Equipment: how many months it is written off over. */
  writeOffMonths: number
  /** The line of the draft this came from. */
  readLine: number | null
}
export const blankBillLine = (): BillFormLine => ({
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
  writeOffMonths: 60,
  readLine: null,
})
/** 5% of the amount, as a starting point that can be changed to what the bill says. */
export const vatOf = (net: string) => {
  const fils = parseMoney(net)
  return fils === null ? '' : (Math.round(fils * 0.05) / 100).toFixed(2)
}

export interface BillStart {
  draftId: string
  supplierId: string
  number: string
  date: string
  lines: BillFormLine[]
  /** What the bill itself says it adds up to. */
  printed: PrintedTotals
}

export type EInvoiceStart = ResponseOf<typeof purchasingApi.einvoiceDraft>

const fromEInvoice = (draft: EInvoiceStart): BillFormLine[] =>
  draft.lines.map((l) => ({
    ...blankBillLine(),
    account: 'other',
    description: l.description,
    net: (l.netFils / 100).toFixed(2),
    vat: (l.vatFils / 100).toFixed(2),
    vatTyped: true,
  }))

export function BillForm({
  einvoice,
  initial,
  onSaved,
  onSupplier,
}: {
  /** A received e-invoice to start from. */
  einvoice?: EInvoiceStart
  /** What was read from a picture, for a person to check. */
  initial?: BillStart
  onSaved: () => void
  /** Another supplier was chosen: what was read is joined to that supplier's habits. */
  onSupplier?: (supplierId: string) => void
}) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const buy = useApi(purchasingApi.ingredients)
  const receipts = useApi(purchasingApi.receipts)
  const [supplierId, setSupplier] = useState(initial?.supplierId ?? einvoice?.supplierId ?? '')
  const [number, setNumber] = useState(initial?.number ?? einvoice?.number ?? '')
  const [date, setDate] = useState(() => initial?.date || einvoice?.date || localDate(new Date()))
  const [file, setFile] = useState<File | null>(null)
  // Deliveries already joined to a line show as ticked.
  const [picked, setChosen] = useState<string[]>([])
  const [receiveNow, setReceiveNow] = useState(false)
  // The supplier charged no VAT and the business declares it.
  const [reverseCharge, setReverseCharge] = useState<'' | 'goods_import' | 'services'>('')
  const [lines, setLines] = useState<BillFormLine[]>(
    () => initial?.lines ?? (einvoice ? fromEInvoice(einvoice) : [blankBillLine()]),
  )
  const save = useAction(purchasingApi.postBill, {
    refreshes: [purchasingApi.bills, purchasingApi.receipts, purchasingApi.billDrafts],
    onDone: () => {
      toast('done', t('common:saved'))
      onSaved()
    },
  })
  const waiting = (receipts.data ?? []).filter((r) => r.supplierId === supplierId && !r.billed)
  const joined = new Set(lines.map((l) => l.receiptLineId))
  const chosen = (receipts.data ?? [])
    .filter((r) => picked.includes(r.id) || r.lines.some((l) => joined.has(l.id)))
    .map((r) => r.id)
  const set = (key: string, change: Partial<BillFormLine>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const toggle = (receipt: Receipt, on: boolean) => {
    setChosen((c) => (on ? [...c, receipt.id] : c.filter((x) => x !== receipt.id)))
    const ids = new Set(receipt.lines.map((l) => l.id))
    setLines((all) => {
      const rest = all.filter(
        (l) => !(l.receiptLineId && ids.has(l.receiptLineId)) && (l.description || l.net || l.ingredientId),
      )
      if (!on) return rest.length ? rest : [blankBillLine()]
      return [
        ...rest,
        ...receipt.lines
          .filter((l) => l.packs > 0)
          .map((l) => {
            const net = (l.valueFils / 100).toFixed(2)
            return {
              ...blankBillLine(),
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
    const vatFils = reverseCharge ? 0 : parseMoney(l.vat || '0')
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
        writeOffMonths: l.account === 'equipment' ? l.writeOffMonths : null,
        readLine: l.readLine,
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
        reverseCharge: reverseCharge || null,
        draftId: initial?.draftId ?? null,
        einvoiceId: einvoice?.einvoiceId ?? null,
      },
    })
  }
  const gaps = initial ? totalsGap(ready, initial.printed) : []
  return (
    <div className="grid gap-4">
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {einvoice && (
        <p className="rounded-card bg-info-soft p-3">
          {t('bills.from_einvoice', { name: einvoice.supplierName, total: format.money(einvoice.totalFils) })}
          {einvoice.supplierId ? '' : ` ${t('bills.choose_supplier', { trn: einvoice.supplierTrn ?? '' })}`}
        </p>
      )}
      <SelectField
        label={t('suppliers.one')}
        value={supplierId}
        onChange={(e) => {
          if (onSupplier) return onSupplier(e.target.value)
          setSupplier(e.target.value)
          setChosen([])
          // What an e-invoice says stays, whoever the supplier turns out to be.
          if (!einvoice) setLines([blankBillLine()])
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
      <SelectField
        label={t('bills.vat_kind')}
        hint={reverseCharge ? t('bills.vat_kind_hint') : undefined}
        value={reverseCharge}
        onChange={(e) => setReverseCharge(e.target.value as typeof reverseCharge)}
        options={[
          { value: '', label: t('bills.vat_on_bill') },
          { value: 'goods_import', label: t('bills.vat_import') },
          { value: 'services', label: t('bills.vat_services') },
        ]}
      />
      {!initial && (
        <label className="grid gap-1.5 text-sm font-medium">
          {t('bills.file')}
          <input
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      )}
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
                onChange={(e) => set(line.key, { account: e.target.value as BillFormLine['account'] })}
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
            {line.account === 'equipment' && (
              <SelectField
                label={t('bills.write_off')}
                hint={t('bills.write_off_hint')}
                value={String(line.writeOffMonths)}
                onChange={(e) => set(line.key, { writeOffMonths: Number(e.target.value) })}
                options={WRITE_OFF_YEARS.map((y) => ({ value: String(y * 12), label: t(`years.${y}`) }))}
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
              {!reverseCharge && (
                <TextField
                  label={t('bills.vat')}
                  inputMode="decimal"
                  dir="ltr"
                  value={line.vat}
                  onChange={(e) => set(line.key, { vat: e.target.value, vatTyped: true })}
                />
              )}
            </div>
            {line.account === 'stock' && item && (
              <PriceWarning ingredientId={item.id} baseUnit={item.baseUnit} qty={line.qty} net={line.net} />
            )}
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
        onClick={() => setLines([...lines, blankBillLine()])}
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
      {gaps.length > 0 && (
        <div role="status">
          <ul className="grid gap-1 rounded-card border border-line p-3 text-warn">
            {gaps.map((g) => (
              <li key={g.what}>
                {t(`reading.gap.${g.what}`, {
                  lines: format.money(g.linesFils),
                  printed: format.money(g.printedFils),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button
        size="lg"
        busy={save.isPending}
        disabled={!supplierId || !number.trim() || ready.length === 0 || ready.length !== lines.length}
        onClick={submit}
      >
        {t('bills.save', { amount: format.money(total) })}
      </Button>
    </div>
  )
}
