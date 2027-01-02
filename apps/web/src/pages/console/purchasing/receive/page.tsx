import {
  type BuyIngredient,
  type PlasticWarning,
  type PurchaseOrder,
  purchasingApi,
} from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSupplierName } from '@/entities/supplier'
import { LicenceWarning } from '@/features/purchasing/licence-warning'
import { packsText, parsePacks } from '@/features/purchasing/lines'
import { PlasticBanWarning } from '@/features/purchasing/plastic-warning'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  IconButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

interface Line {
  key: string
  ingredientId: string
  orderLineId: string | null
  /** What the order line asked for. */
  orderedId: string
  /** Something else came in its place. */
  substitute: boolean
  packName: string
  packQty: number
  packs: string
  priceFils: number | null
  batchCode: string
  expiresOn: string
  temperature: string
  refused: string
  refuseReason: string
  free: string
  consigned: boolean
}
const blank = (): Line => ({
  key: newId(),
  ingredientId: '',
  orderLineId: null,
  orderedId: '',
  substitute: false,
  packName: '',
  packQty: 0,
  packs: '',
  priceFils: null,
  batchCode: '',
  expiresOn: '',
  temperature: '',
  refused: '',
  refuseReason: '',
  free: '',
  consigned: false,
})
const fromOrder = (order: PurchaseOrder): Line[] =>
  order.lines.flatMap((l) => {
    const left = Math.round(((l.packQty * l.packs) / 1_000 - l.receivedQty) / (l.packQty / 1_000))
    return left > 0
      ? [
          {
            ...blank(),
            ingredientId: l.ingredientId,
            orderLineId: l.id,
            orderedId: l.ingredientId,
            packName: l.packName,
            packQty: l.packQty,
            packs: packsText(left),
            priceFils: l.priceFils,
          },
        ]
      : []
  })

const inDays = (days: number) => localDate(new Date(Date.now() + days * 86_400_000))

export default function ReceivePage() {
  const t = useT('purchasing')
  const supplierName = useSupplierName()
  const format = useFormat()
  const orders = useApi(purchasingApi.orders, { live: ['purchasing'] })
  const receipts = useApi(purchasingApi.receipts, { live: ['purchasing'] })
  const [form, setForm] = useState<{ key: string; order: PurchaseOrder | null } | null>(null)
  const open = orders.data?.filter((o) => ['approved', 'sent', 'partly_received'].includes(o.status)) ?? []
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={t('receive.title')} intro={t('receive.intro')} />
      {form ? (
        <Delivery key={form.key} order={form.order} onDone={() => setForm(null)} />
      ) : (
        <div className="grid gap-3">
          {open.map((o) => (
            <Button key={o.id} size="lg" onClick={() => setForm({ key: o.id, order: o })}>
              {t('orders.heading', { number: o.number, supplier: supplierName(o) })}
            </Button>
          ))}
          <Button size="lg" variant="secondary" onClick={() => setForm({ key: newId(), order: null })}>
            {t('receive.without_order')}
          </Button>
          <QueryView query={receipts}>
            {(list) =>
              list.length === 0 ? null : (
                <Card title={t('receive.earlier')}>
                  <ul className="grid gap-2">
                    {list.slice(0, 20).map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap justify-between gap-2 border-b border-line pb-2"
                      >
                        <span>
                          {supplierName(r)}
                          <span className="block text-sm text-ink-soft">{format.date(r.receivedOn)}</span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          {r.photoFileId && (
                            <a
                              className="font-medium text-brand underline"
                              href={fileUrl(r.photoFileId)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {t('receive.see_photo')}
                            </a>
                          )}
                          {r.lines.some((l) => l.refusedPacks > 0) && (
                            <Badge tone="warn">{t('receive.refused_some')}</Badge>
                          )}
                          {r.lines.some((l) => l.consigned) && (
                            <Badge tone="info">{t('receive.on_consignment')}</Badge>
                          )}
                          {!r.lines.every((l) => l.consigned) && (
                            <Badge tone={r.billed ? 'good' : 'neutral'}>
                              {t(r.billed ? 'receive.billed' : 'receive.not_billed')}
                            </Badge>
                          )}
                          <span className="num">{format.money(r.valueFils)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )
            }
          </QueryView>
        </div>
      )}
    </div>
  )
}

function Delivery({ order, onDone }: { order: PurchaseOrder | null; onDone: () => void }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const buy = useApi(purchasingApi.ingredients)
  const [supplierId, setSupplier] = useState(order?.supplierId ?? '')
  const [reference, setReference] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [licenceReason, setLicenceReason] = useState('')
  const [lines, setLines] = useState<Line[]>(order ? fromOrder(order) : [blank()])
  const save = useAction(purchasingApi.receive, {
    refreshes: [purchasingApi.receipts, purchasingApi.orders, purchasingApi.suggestions],
    onDone: () => {
      toast('done', t('receive.done'))
      onDone()
    },
  })
  const set = (key: string, change: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const ready = lines.flatMap((l) => {
    const packs = parsePacks(l.packs || '0') ?? 0
    const refusedPacks = parsePacks(l.refused || '0') ?? 0
    const freePacks = parsePacks(l.free || '0') ?? 0
    if (!l.ingredientId || (packs === 0 && refusedPacks === 0 && freePacks === 0)) return []
    const degrees = l.temperature.trim() === '' ? null : Number(l.temperature.replace(',', '.'))
    return [
      {
        ingredientId: l.ingredientId,
        orderLineId: l.orderLineId,
        packName: l.packName,
        packQty: l.packQty,
        packs,
        priceFils: l.priceFils ?? 0,
        batchCode: l.batchCode || null,
        expiresOn: l.expiresOn || null,
        temperatureTenthC: degrees === null || !Number.isFinite(degrees) ? null : Math.round(degrees * 10),
        refusedPacks,
        refuseReason: l.refuseReason || null,
        freePacks,
        consigned: l.consigned,
      },
    ]
  })
  const submit = async () => {
    let photoFileId: string | null = null
    if (photo) photoFileId = (await uploadFile(photo, { origin: 'document' })).id
    save.mutate({
      body: {
        supplierId,
        orderId: order?.id ?? null,
        reference: reference || null,
        note: note || null,
        photoFileId,
        licenceOverride: licenceReason || null,
        lines: ready,
      },
    })
  }
  return (
    <div className="grid gap-4">
      <SelectField
        label={t('suppliers.one')}
        value={supplierId}
        disabled={order !== null}
        onChange={(e) => setSupplier(e.target.value)}
        placeholder={t('choose')}
        options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: name(s) }))}
      />
      <LicenceWarning supplierId={supplierId} reason={licenceReason} onReason={setLicenceReason} />
      {lines.map((line) => (
        <DeliveryLine
          key={line.key}
          line={line}
          ingredients={buy.data?.ingredients ?? []}
          ban={buy.data?.banned.find((b) => b.ingredientId === line.ingredientId)}
          fromOrder={line.orderLineId !== null}
          onChange={(change) => set(line.key, change)}
          onRemove={() => setLines(lines.filter((l) => l.key !== line.key))}
        />
      ))}
      <Button
        variant="secondary"
        size="lg"
        icon={<Plus className="size-5" aria-hidden />}
        onClick={() => setLines([...lines, blank()])}
      >
        {t('add_line')}
      </Button>
      <TextField
        label={t('receive.reference')}
        dir="ltr"
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <TextField label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="grid gap-1.5 text-sm font-medium">
        {t('receive.photo')}
        <input
          type="file"
          accept="image/*,application/pdf"
          capture="environment"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Button size="lg" busy={save.isPending} disabled={!supplierId || ready.length === 0} onClick={submit}>
        {t('receive.save')}
      </Button>
      <Button size="lg" variant="quiet" onClick={onDone}>
        {t('common:cancel')}
      </Button>
    </div>
  )
}

function DeliveryLine({
  line,
  ingredients,
  ban,
  fromOrder: ordered,
  onChange,
  onRemove,
}: {
  line: Line
  ingredients: BuyIngredient[]
  ban: PlasticWarning | undefined
  fromOrder: boolean
  onChange: (change: Partial<Line>) => void
  onRemove: () => void
}) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const item = ingredients.find((x) => x.id === line.ingredientId)
  const asked = ingredients.find((x) => x.id === line.orderedId)
  const cold = item && item.storage !== 'ambient'
  const standard = item
    ? [
        item.baseUnit === 'g'
          ? { name: t('common:unit.kg'), qty: 1_000_000 }
          : item.baseUnit === 'ml'
            ? { name: t('common:unit.l'), qty: 1_000_000 }
            : { name: t('common:unit.pc'), qty: 1_000 },
        ...item.packs,
        ...(line.packName ? [{ name: line.packName, qty: line.packQty }] : []),
      ]
    : []
  const packs = [...new Map(standard.map((p) => [p.name, p])).values()]
  const refused = (parsePacks(line.refused || '0') ?? 0) > 0
  return (
    <fieldset className="grid gap-3 rounded-card border border-line bg-surface p-3">
      <legend className="sr-only">{item ? name(item) : t('ingredient')}</legend>
      <div className="flex items-end gap-2">
        <SelectField
          className="flex-1"
          label={t('ingredient')}
          value={line.ingredientId}
          disabled={ordered && !line.substitute}
          onChange={(e) => {
            const next = ingredients.find((x) => x.id === e.target.value)
            const first = next?.packs[0]
            onChange({
              ingredientId: e.target.value,
              packName:
                first?.name ??
                t(`common:unit.${next?.baseUnit === 'g' ? 'kg' : next?.baseUnit === 'ml' ? 'l' : 'pc'}`),
              packQty: first?.qty ?? (next?.baseUnit === 'pc' ? 1_000 : 1_000_000),
            })
          }}
          placeholder={t('choose')}
          options={ingredients
            .filter((x) => !asked || x.baseUnit === asked.baseUnit)
            .map((x) => ({ value: x.id, label: name(x) }))}
        />
        <IconButton label={t('common:delete')} onClick={onRemove}>
          <Trash2 className="size-4.5" aria-hidden />
        </IconButton>
      </div>
      {ordered &&
        asked &&
        (line.substitute ? (
          <p className="text-sm text-warn">{t('receive.instead_of', { name: name(asked) })}</p>
        ) : (
          <Button variant="quiet" size="lg" onClick={() => onChange({ substitute: true })}>
            {t('receive.something_else')}
          </Button>
        ))}
      {item && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t('receive.accepted')}
              inputMode="decimal"
              dir="ltr"
              value={line.packs}
              onChange={(e) => onChange({ packs: e.target.value })}
            />
            <SelectField
              label={t('pack')}
              value={line.packName}
              disabled={ordered && !line.substitute}
              onChange={(e) =>
                onChange({
                  packName: e.target.value,
                  packQty: packs.find((p) => p.name === e.target.value)?.qty ?? line.packQty,
                })
              }
              options={packs.map((p) => ({ value: p.name, label: p.name }))}
            />
          </div>
          <MoneyField
            label={t('pack_price')}
            value={line.priceFils}
            onChange={(priceFils) => onChange({ priceFils })}
          />
          <div className="grid grid-cols-2 gap-3">
            {cold && (
              <TextField
                label={t('receive.temperature')}
                inputMode="decimal"
                dir="ltr"
                value={line.temperature}
                onChange={(e) => onChange({ temperature: e.target.value })}
              />
            )}
            <TextField
              type="date"
              label={t('receive.expires')}
              value={line.expiresOn}
              onChange={(e) => onChange({ expiresOn: e.target.value })}
            />
            <TextField
              label={t('receive.batch')}
              dir="ltr"
              value={line.batchCode}
              onChange={(e) => onChange({ batchCode: e.target.value })}
            />
            <TextField
              label={t('receive.refused')}
              inputMode="decimal"
              dir="ltr"
              value={line.refused}
              onChange={(e) => onChange({ refused: e.target.value })}
            />
          </div>
          <TextField
            label={t('receive.free')}
            hint={t('receive.free_hint')}
            inputMode="decimal"
            dir="ltr"
            value={line.free}
            onChange={(e) => onChange({ free: e.target.value })}
          />
          <Toggle
            label={t('receive.consigned')}
            checked={line.consigned}
            onChange={(consigned) => onChange({ consigned })}
          />
          {item.traceable && !line.expiresOn && !line.batchCode && (
            <div className="grid gap-2 text-sm text-ink-soft">
              <p>{t('receive.no_batch')}</p>
              {item.shelfLifeDays !== null && (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => onChange({ expiresOn: inDays(item.shelfLifeDays ?? 0) })}
                >
                  {t('receive.use_by_guess', { date: format.date(inDays(item.shelfLifeDays)) })}
                </Button>
              )}
            </div>
          )}
          {ban && <PlasticBanWarning ban={ban} />}
          {refused && (
            <TextField
              label={t('receive.reason')}
              value={line.refuseReason}
              onChange={(e) => onChange({ refuseReason: e.target.value })}
            />
          )}
        </>
      )}
    </fieldset>
  )
}
