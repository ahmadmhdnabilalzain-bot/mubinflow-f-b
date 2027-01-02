import {
  type BuyIngredient,
  type PlasticWarning,
  purchasingApi,
  type ReceivingBoard,
  type ReceivingOrder,
} from '@mubinflow/contracts'
import { localDate, newId, priceAtPack } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSupplierName } from '@/entities/supplier'
import { BannedReason } from '@/features/purchasing/banned-reason'
import { LicenceWarning } from '@/features/purchasing/licence-warning'
import { packsText, parsePacks } from '@/features/purchasing/lines'
import { PlasticBanWarning } from '@/features/purchasing/plastic-warning'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { markSeen, seenKeys, useSending } from '@/shared/lib/sending-key.ts'
import {
  AlreadySaved,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  IconButton,
  MoneyField,
  PageHeader,
  PhotoPick,
  QueryView,
  SavedLately,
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
const fromOrder = (order: ReceivingOrder): Line[] =>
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
  const board = useApi(purchasingApi.receiving, { live: ['purchasing'] })
  const [form, setForm] = useState<{ key: string; order: ReceivingOrder | null } | null>(null)
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={t('receive.title')} intro={t('receive.intro')} />
      <QueryView query={board}>
        {(data) =>
          form ? (
            <Delivery key={form.key} board={data} order={form.order} onDone={() => setForm(null)} />
          ) : (
            <div className="grid gap-3">
              {data.orders.map((o) => (
                <Button key={o.id} size="lg" onClick={() => setForm({ key: o.id, order: o })}>
                  {t('orders.heading', { number: o.number, supplier: supplierName(o) })}
                </Button>
              ))}
              <Button size="lg" variant="secondary" onClick={() => setForm({ key: newId(), order: null })}>
                {t('receive.without_order')}
              </Button>
              {data.receipts.length > 0 && (
                <Card title={t('receive.earlier')}>
                  <ul className="grid gap-2">
                    {data.receipts.map((r) => (
                      <Earlier key={r.id} receipt={r} prices={data.prices} />
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )
        }
      </QueryView>
    </div>
  )
}

/** One earlier delivery. Opened, it says what came, what was sent back and why. */
function Earlier({ receipt: r, prices }: { receipt: ReceivingBoard['receipts'][number]; prices: boolean }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const supplierName = useSupplierName()
  const [open, setOpen] = useState(false)
  return (
    <li className="grid gap-2 border-b border-line pb-2">
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="font-medium">
            {t('receive.delivery', { number: r.number })} · {supplierName(r)}
          </span>
          <span className="block text-sm text-ink-soft">{format.date(r.receivedOn)}</span>
        </button>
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
          {r.lines.some((l) => l.refusedPacks > 0) && <Badge tone="warn">{t('receive.refused_some')}</Badge>}
          {r.lines.some((l) => l.consigned) && <Badge tone="info">{t('receive.on_consignment')}</Badge>}
          {prices && !r.lines.every((l) => l.consigned) && (
            <Badge tone={r.billed ? 'good' : 'neutral'}>
              {t(r.billed ? 'receive.billed' : 'receive.not_billed')}
            </Badge>
          )}
          {r.valueFils !== null && <span className="num">{format.money(r.valueFils)}</span>}
        </span>
      </div>
      {open && (
        <ul className="grid gap-1 text-sm">
          {r.lines.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a saved delivery never move
            <li key={i}>
              {l.packs > 0 && (
                <bdi className="block">{`${format.number(l.packs / 1_000)} × ${l.packName}: ${name(l)}`}</bdi>
              )}
              {l.refusedPacks > 0 && (
                <span className="block text-warn">
                  {t('receive.sent_back', {
                    packs: format.number(l.refusedPacks / 1_000),
                    reason: l.refuseReason ?? '',
                  })}
                  {l.packs > 0 ? '' : ` (${name(l)})`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function Delivery({
  board,
  order,
  onDone,
}: {
  board: ReceivingBoard
  order: ReceivingOrder | null
  onDone: () => void
}) {
  const t = useT('purchasing')
  const name = useLocalName()
  const toast = useToast()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const [supplierId, setSupplier] = useState(order?.supplierId ?? '')
  const [reference, setReference] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [licenceReason, setLicenceReason] = useState('')
  const [bannedReason, setBannedReason] = useState('')
  const [lines, setLines] = useState<Line[]>(order ? fromOrder(order) : [blank()])
  const sending = useSending()
  const [changed, setChanged] = useState(false)
  /** Saved the first time, and the form was changed since: say what is there. */
  const [kept, setKept] = useState<{ number: number; lines: string[] } | null>(null)
  const save = useAction(purchasingApi.receive, {
    refreshes: [
      purchasingApi.receiving,
      purchasingApi.receipts,
      purchasingApi.orders,
      purchasingApi.suggestions,
    ],
    onDone: ({ already }) => {
      sending.answered()
      if (already && changed) return setKept(already)
      toast(
        'done',
        already ? t('common:saved_before', { time: format.dateTime(already.at) }) : t('receive.done'),
      )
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
        priceFils: board.prices ? l.priceFils : null,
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
  /** What the order said for the pack that came, when the price typed is another one. */
  const orderedInstead = (line: Line) => {
    const ordered = order?.lines.find((l) => l.id === line.orderLineId)
    if (!board.prices || ordered?.priceFils == null || line.priceFils === null) return null
    const was = priceAtPack({ priceFils: ordered.priceFils, packQty: ordered.packQty }, line.packQty)
    return was === line.priceFils ? null : was
  }
  const unlike = lines.flatMap((l) => {
    const was = orderedInstead(l)
    return was === null || !(parsePacks(l.packs || '0') ?? 0) || l.priceFils === null
      ? []
      : [{ key: l.key, ingredientId: l.ingredientId, was, now: l.priceFils }]
  })
  const [asking, setAsking] = useState(false)
  const compared = ({ was, now }: { was: number; now: number }) =>
    t('receive.price_compare', {
      ordered: format.money(was),
      received: format.money(now),
      difference: `${now > was ? '+' : '−'}${format.money(Math.abs(now - was))}`,
    })
  const submit = async (another = false) => {
    setAsking(false)
    let photoFileId: string | null = null
    if (photo) photoFileId = (await uploadFile(photo, { origin: 'document' })).id
    const said = {
      supplierId,
      orderId: order?.id ?? null,
      reference: reference || null,
      note: note || null,
      licenceOverride: licenceReason || null,
      bannedOverride: bannedReason || null,
      lines: ready,
    }
    const form = sending.form(said)
    setChanged(form.changed)
    setKept(null)
    save.mutate({
      body: { ...said, sendingKey: form.key, seenKeys: seenKeys(), another, photoFileId },
    })
  }
  return (
    <div className="grid gap-4">
      <SelectField
        label={t('suppliers.one')}
        value={supplierId}
        disabled={order !== null}
        onChange={(e) => {
          const chosen = e.target.value
          setSupplier(chosen)
          setLines((all) =>
            all.map((l) => {
              const asks = board.ingredients
                .find((i) => i.id === l.ingredientId)
                ?.prices.find((p) => p.supplierId === chosen)
              return asks && l.orderLineId === null
                ? { ...l, packName: asks.packName, packQty: asks.packQty, priceFils: asks.priceFils }
                : l
            }),
          )
        }}
        placeholder={t('choose')}
        options={board.suppliers.map((s) => ({ value: s.id, label: name(s) }))}
      />
      <BannedReason
        ingredientIds={lines.map((l) => l.ingredientId)}
        banned={board.banned}
        reason={bannedReason}
        onReason={setBannedReason}
      />
      <LicenceWarning
        supplierId={supplierId}
        reason={licenceReason}
        onReason={setLicenceReason}
        lapsedSuppliers={board.lapsedSuppliers}
      />
      {lines.map((line) => (
        <DeliveryLine
          key={line.key}
          line={line}
          ingredients={board.ingredients}
          prices={board.prices}
          ban={board.banned.find((b) => b.ingredientId === line.ingredientId)}
          fromOrder={line.orderLineId !== null}
          supplierId={supplierId}
          priceNote={unlike.filter((u) => u.key === line.key).map(compared)[0]}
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
      <PhotoPick label={t('receive.photo')} file={photo} accept="image/*,application/pdf" onPick={setPhoto} />
      <SavedLately
        error={save.error}
        busy={save.isPending}
        onAnother={() => submit(true)}
        onSame={(key) => {
          markSeen(key)
          onDone()
        }}
      />
      {save.error && save.error.code !== 'saved_lately' && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {kept && <AlreadySaved title={t('receive.already', { number: kept.number })} lines={kept.lines} />}
      <Button
        size="lg"
        busy={save.isPending}
        disabled={!supplierId || ready.length === 0 || kept !== null}
        onClick={() => (unlike.length > 0 ? setAsking(true) : submit())}
      >
        {t('receive.save')}
      </Button>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => submit()}
        title={t('receive.price_differs')}
        body={t('receive.price_differs_body')}
        action={t('receive.price_confirm')}
      >
        <ul className="grid gap-1">
          {unlike.map((u) => (
            <li key={u.key}>
              <span className="font-medium">
                {name(board.ingredients.find((i) => i.id === u.ingredientId) ?? { name: '', nameAr: null })}
              </span>
              <span className="block">{compared(u)}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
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
  prices,
  fromOrder: ordered,
  supplierId,
  priceNote,
  onChange,
  onRemove,
}: {
  line: Line
  ingredients: BuyIngredient[]
  ban: PlasticWarning | undefined
  prices: boolean
  fromOrder: boolean
  supplierId: string
  /** Ordered and typed price side by side, when they differ. */
  priceNote: string | undefined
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
  /** An ordered line keeps its unit price when another pack came: a box price must not become the price of a kilo. */
  const repriced = (packQty: number) =>
    ordered && line.priceFils !== null
      ? { priceFils: priceAtPack({ priceFils: line.priceFils, packQty: line.packQty }, packQty) }
      : {}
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
            const packQty = first?.qty ?? (next?.baseUnit === 'pc' ? 1_000 : 1_000_000)
            const asks = next?.prices.find((p) => p.supplierId === supplierId)
            onChange({
              ...repriced(packQty),
              ingredientId: e.target.value,
              packName:
                first?.name ??
                t(`common:unit.${next?.baseUnit === 'g' ? 'kg' : next?.baseUnit === 'ml' ? 'l' : 'pc'}`),
              packQty,
              // Typed by hand, the supplier's own price is filled in.
              ...(ordered
                ? {}
                : asks
                  ? { packName: asks.packName, packQty: asks.packQty, priceFils: asks.priceFils }
                  : { priceFils: null }),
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
              onChange={(e) => {
                const packQty = packs.find((p) => p.name === e.target.value)?.qty ?? line.packQty
                onChange({ ...repriced(packQty), packName: e.target.value, packQty })
              }}
              options={packs.map((p) => ({ value: p.name, label: p.name }))}
            />
          </div>
          {prices && (
            <MoneyField
              label={t('pack_price')}
              value={line.priceFils}
              onChange={(priceFils) => onChange({ priceFils })}
            />
          )}
          {priceNote && (
            <p role="status" className="font-medium text-warn">
              {priceNote}
            </p>
          )}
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
