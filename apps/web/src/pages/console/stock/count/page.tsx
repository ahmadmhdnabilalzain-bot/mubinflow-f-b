import { type Count, type CountLine, stockApi } from '@mubinflow/contracts'
import { openBottleQty } from '@mubinflow/core'
import { ArrowDown, ArrowUp, Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { BarcodeEntry } from '@/features/stock/barcode'
import { useCountOutbox } from '@/features/stock/count-outbox'
import { parseQty, QtyField, useUnits } from '@/features/stock/units.tsx'
import { VoiceButton } from '@/features/stock/voice-button.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  IconButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function CountPage() {
  const t = useT('stock')
  const [search, setSearch] = useSearchParams()
  const id = search.get('id')
  const { can } = useSession()
  const counts = useApi(stockApi.counts, { live: ['stock.count'] })
  const current = counts.data?.find((c) => c.id === id)
  const back = () => setSearch({})
  if (current?.status === 'open') return <Sheet id={current.id} onBack={back} />
  if (current && can('stock.approve_count')) return <Review id={current.id} onBack={back} />
  return (
    <>
      <PageHeader title={t('count.title')} intro={t('count.intro')} />
      <QueryView query={counts}>
        {(list) => <Start list={list} onOpen={(countId) => setSearch({ id: countId })} />}
      </QueryView>
    </>
  )
}

function Start({ list, onOpen }: { list: Count[]; onOpen: (id: string) => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const places = useApi(stockApi.places)
  const start = useAction(stockApi.startCount, {
    refreshes: [stockApi.counts],
    onDone: ({ id }) => onOpen(id),
  })
  const open = list.find((c) => c.status === 'open')
  return (
    <div className="grid max-w-2xl gap-6">
      {start.error && (
        <p role="alert" className="text-danger">
          {errorText(start.error)}
        </p>
      )}
      {open ? (
        <Button size="lg" onClick={() => onOpen(open.id)}>
          {t('count.continue', { done: open.counted, total: open.lines })}
        </Button>
      ) : (
        <div className="grid gap-3">
          <Button
            size="lg"
            busy={start.isPending}
            onClick={() => start.mutate({ body: { kind: 'tonight' } })}
          >
            {t('count.tonight')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => start.mutate({ body: { kind: 'daily' } })}>
            {t('count.daily')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => start.mutate({ body: { kind: 'full' } })}>
            {t('count.full')}
          </Button>
          {(places.data?.length ?? 0) > 1 &&
            places.data?.map((p) => (
              <Button
                key={p.id}
                size="lg"
                variant="secondary"
                onClick={() => start.mutate({ body: { kind: 'place', placeId: p.id } })}
              >
                {t('count.place', { place: name(p) })}
              </Button>
            ))}
        </div>
      )}
      {list.some((c) => c.status !== 'open') && (
        <Table
          caption={t('count.earlier')}
          rows={list.filter((c) => c.status !== 'open')}
          rowKey={(c) => c.id}
          {...(can('stock.approve_count') ? { onOpen: (c: Count) => onOpen(c.id) } : {})}
          columns={[
            { key: 'date', header: t('count.earlier'), cell: (c) => format.dateTime(c.createdAt) },
            { key: 'by', header: t('count.by'), optional: true, cell: (c) => c.startedBy },
            {
              key: 'status',
              header: t('count.status'),
              cell: (c) => (
                <Badge tone={c.status === 'submitted' ? 'warn' : 'neutral'}>
                  {t(`count.is.${c.status}`)}
                </Badge>
              ),
            },
          ]}
        />
      )}
    </div>
  )
}

/**
 * One shelf at a time, on a phone, in the order the person walks it. Every entry is kept on the phone as soon as the
 * field is left and sent when there is a connection, so a cold room without signal loses nothing.
 */
function Sheet({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const errorText = useErrorText('stock')
  const sheet = useApi(stockApi.countSheet, { params: { id }, live: ['stock.count'] })
  const outbox = useCountOutbox(id)
  const [place, setPlace] = useState('')
  const [arranging, setArranging] = useState(false)
  const submit = useAction(stockApi.submitCount, { refreshes: [stockApi.counts], onDone: onBack })
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={t('count.sheet')}
        intro={t('count.blind')}
        actions={
          <Button variant="secondary" onClick={onBack}>
            {t('count.pause')}
          </Button>
        }
      />
      <QueryView query={sheet}>
        {({ count, places, lines: saved, barcodes }) => {
          // What waits on the phone counts as counted.
          const lines = saved.map((l) => {
            const held = outbox.waiting.find(
              (e) => e.ingredientId === l.ingredientId && e.placeId === l.placeId,
            )
            return held ? { ...l, countedQty: held.qty } : l
          })
          const used = places.filter((p) => lines.some((l) => l.placeId === p.id))
          const chosen = used.find((p) => p.id === place)?.id ?? used[0]?.id ?? ''
          const shelf = lines.filter((l) => l.placeId === chosen)
          return (
            <div className="grid gap-4">
              <Finder lines={lines} barcodes={barcodes} onFound={(line) => setPlace(line.placeId)} />
              {used.length > 1 && (
                <ChipGroup
                  label={t('count.shelf')}
                  value={[chosen]}
                  onChange={(v) => setPlace(v.at(-1) ?? chosen)}
                  options={used.map((p) => ({ value: p.id, label: name(p) }))}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink-soft" role="status">
                  {t('count.progress', {
                    done: lines.filter((l) => l.countedQty !== null).length,
                    total: count.lines,
                  })}
                </p>
                {shelf.length > 1 && (
                  <Button variant="quiet" onClick={() => setArranging(!arranging)}>
                    {t(arranging ? 'count.arranged' : 'count.arrange')}
                  </Button>
                )}
              </div>
              {outbox.waiting.length > 0 && (
                <p role="status" className="rounded-card border border-line p-3 text-warn">
                  {t('count.waiting', { count: outbox.waiting.length })}
                </p>
              )}
              {outbox.refused.map(({ entry, error }) => (
                <div
                  key={entry.key}
                  role="alert"
                  className="flex items-center justify-between gap-2 text-danger"
                >
                  <span>
                    {t('count.refused', {
                      name: name(lines.find((l) => l.ingredientId === entry.ingredientId) ?? { name: '' }),
                      reason: errorText(error),
                    })}
                  </span>
                  <Button variant="quiet" onClick={() => outbox.dismiss(entry.key)}>
                    {t('common:close')}
                  </Button>
                </div>
              ))}
              {arranging ? (
                <Arrange lines={lines} placeId={chosen} />
              ) : (
                <ul className="grid gap-3">
                  {shelf.map((l) => (
                    <Shelf
                      key={`${l.ingredientId}:${l.placeId}`}
                      line={l}
                      onEntered={(qty) =>
                        outbox.add({ ingredientId: l.ingredientId, placeId: l.placeId, qty })
                      }
                    />
                  ))}
                </ul>
              )}
              {count.counted > 0 && count.counted < count.lines && (
                <p role="status" className="text-warn">
                  {t('count.left_out', { left: count.lines - count.counted })}
                </p>
              )}
              {submit.error && (
                <p role="alert" className="text-danger">
                  {errorText(submit.error)}
                </p>
              )}
              <Button
                size="lg"
                busy={submit.isPending}
                disabled={count.counted === 0 || outbox.waiting.length > 0}
                onClick={() => submit.mutate({ params: { id } })}
              >
                {t('count.finish')}
              </Button>
            </div>
          )
        }}
      </QueryView>
    </div>
  )
}

const boxId = (line: { ingredientId: string; placeId: string }) =>
  `count-${line.ingredientId}-${line.placeId}`

/** A code on a pack takes the person to its line. An unknown one is asked about once. */
function Finder({
  lines,
  barcodes,
  onFound,
}: {
  lines: readonly CountLine[]
  barcodes: readonly { code: string; ingredientId: string }[]
  onFound: (line: CountLine) => void
}) {
  const t = useT('stock')
  const name = useLocalName()
  const errorText = useErrorText('stock')
  const [unknown, setUnknown] = useState<string | null>(null)
  const [go, setGo] = useState<string | null>(null)
  // What was just said, before the sheet has come back with it.
  const [told, setTold] = useState<ReadonlyMap<string, string>>(new Map())
  const link = useAction(stockApi.linkBarcode, { refreshes: [stockApi.countSheet] })
  useEffect(() => {
    if (!go) return
    // The shelf may only just have been shown.
    const row = document.getElementById(go)
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector('input')?.focus()
    setGo(null)
  }, [go])
  const show = (ingredientId: string) => {
    const line = lines.find((l) => l.ingredientId === ingredientId)
    if (!line) return false
    onFound(line)
    setGo(boxId(line))
    return true
  }
  return (
    <div className="grid gap-2">
      <BarcodeEntry
        onCode={(code) => {
          const known = told.get(code) ?? barcodes.find((b) => b.code === code)?.ingredientId
          setUnknown(known && show(known) ? null : code)
        }}
      />
      {unknown !== null && (
        <SelectField
          label={t('count.which', { code: unknown })}
          value=""
          placeholder={t('recipe.choose')}
          options={[
            ...new Map(
              lines.map((l) => [l.ingredientId, { value: l.ingredientId, label: name(l) }]),
            ).values(),
          ]}
          onChange={(e) => {
            const ingredientId = e.target.value
            link.mutate({ params: { code: unknown }, body: { ingredientId } })
            setTold(new Map(told).set(unknown, ingredientId))
            setUnknown(null)
            show(ingredientId)
          }}
        />
      )}
      {link.error && (
        <p role="alert" className="text-danger">
          {errorText(link.error)}
        </p>
      )}
    </div>
  )
}

function Arrange({ lines, placeId }: { lines: readonly CountLine[]; placeId: string }) {
  const t = useT('stock')
  const name = useLocalName()
  const errorText = useErrorText('stock')
  const save = useAction(stockApi.arrangeShelf, { refreshes: [stockApi.countSheet] })
  const shelf = lines.filter((l) => l.placeId === placeId)
  const move = (from: number, to: number) => {
    const next = [...shelf]
    next.splice(to, 0, ...next.splice(from, 1))
    // The other shelves keep their order.
    const all = [...next, ...lines.filter((l) => l.placeId !== placeId)]
    save.mutate({ body: { ingredientIds: [...new Set(all.map((l) => l.ingredientId))] } })
  }
  return (
    <>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <ol className="grid gap-2">
        {shelf.map((l, i) => (
          <li
            key={l.ingredientId}
            className="flex items-center gap-2 rounded-card border border-line bg-surface p-2"
          >
            <span className="flex-1 text-lg">{name(l)}</span>
            <IconButton
              size="lg"
              label={t('count.up', { name: name(l) })}
              disabled={i === 0 || save.isPending}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp className="size-5" aria-hidden />
            </IconButton>
            <IconButton
              size="lg"
              label={t('count.down', { name: name(l) })}
              disabled={i === shelf.length - 1 || save.isPending}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown className="size-5" aria-hidden />
            </IconButton>
          </li>
        ))}
      </ol>
    </>
  )
}

function Shelf({ line, onEntered }: { line: CountLine; onEntered: (qty: number | null) => void }) {
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const t = useT('stock')
  const [value, setValue] = useState(line.countedQty)
  const [weighed, setWeighed] = useState('')
  const { bottleQty, bottleFullG: fullG, bottleTareG: tareG } = line
  // What is on the scale is added to the full bottles already entered.
  const addWeighed =
    bottleQty && fullG && tareG
      ? () => {
          const next = (value ?? 0) + openBottleQty(Number(weighed), { bottleQty, fullG, tareG })
          setValue(next)
          setWeighed('')
          onEntered(next)
        }
      : null
  return (
    <li id={boxId(line)} className="grid gap-2 rounded-card border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-lg font-medium">{name(line)}</span>
        {line.countedQty !== null && (
          <span className="flex items-center gap-1 text-sm text-brand-strong">
            <Check className="size-4" aria-hidden />
            <bdi>{format.qty(line.countedQty, line.baseUnit)}</bdi>
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <QtyField
          large
          hideLabel
          className="flex-1"
          label={name(line)}
          value={value}
          start={line.bottleQty ? 'bottle' : ''}
          units={units(line)}
          onChange={setValue}
          onDone={() => {
            if (value !== line.countedQty) onEntered(value)
          }}
        />
        <VoiceButton
          name={name(line)}
          onHeard={(said) => {
            // In the unit counted in first: bottles where there are bottles.
            const unit = units(line).find((u) => u.key === 'bottle') ?? units(line)[0]
            const qty = unit ? parseQty(said, unit.qty) : null
            if (qty === null) return
            setValue(qty)
            onEntered(qty)
          }}
        />
      </div>
      {addWeighed && (
        <div className="flex items-end gap-2">
          <TextField
            label={t('count.weigh', { name: name(line) })}
            inputMode="numeric"
            dir="ltr"
            value={weighed}
            onChange={(e) => setWeighed(e.target.value.replace(/\D/g, ''))}
          />
          <Button size="lg" variant="secondary" disabled={!weighed} onClick={addWeighed}>
            {t('count.weigh_add')}
          </Button>
        </div>
      )}
    </li>
  )
}

function Review({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('stock')
  const review = useApi(stockApi.reviewCount, { params: { id }, live: ['stock.count'] })
  const close = useAction(stockApi.closeCount, {
    refreshes: [stockApi.counts, stockApi.reviewCount, stockApi.list],
  })
  return (
    <>
      <PageHeader
        title={t('count.review')}
        intro={t('count.review_intro')}
        actions={
          <>
            <Button variant="secondary" onClick={onBack}>
              {t('common:back')}
            </Button>
            <PrintButton />
          </>
        }
      />
      <QueryView query={review}>
        {({ count, lines, totalFils }) => (
          <div className="grid gap-4">
            {totalFils !== null && (
              <Card>
                <p className="text-sm text-ink-soft">{t('count.total')}</p>
                <p
                  className={
                    totalFils < 0 ? 'text-2xl font-semibold text-danger num' : 'text-2xl font-semibold num'
                  }
                >
                  {format.money(totalFils)}
                </p>
              </Card>
            )}
            {lines.length === 0 ? (
              <EmptyState title={t('count.nothing')} />
            ) : (
              <Table
                caption={t('count.review')}
                rows={lines}
                rowKey={(l) => `${l.ingredientId}:${l.placeId}`}
                columns={[
                  { key: 'name', header: t('ingredient.name'), cell: name },
                  {
                    key: 'expected',
                    header: t('count.expected'),
                    align: 'end',
                    optional: true,
                    cell: (l) => <bdi>{format.qty(l.expectedQty, l.baseUnit)}</bdi>,
                  },
                  {
                    key: 'counted',
                    header: t('count.counted'),
                    align: 'end',
                    cell: (l) => <bdi>{format.qty(l.countedQty ?? 0, l.baseUnit)}</bdi>,
                  },
                  {
                    key: 'diff',
                    header: t('count.difference'),
                    align: 'end',
                    cell: (l) => (
                      <bdi dir="ltr" className={l.differenceQty < 0 ? 'font-medium text-danger' : ''}>
                        {l.differenceQty > 0 ? '+' : ''}
                        {format.qty(l.differenceQty, l.baseUnit)}
                      </bdi>
                    ),
                  },
                  {
                    key: 'value',
                    header: t('list.value'),
                    align: 'end',
                    optional: true,
                    cell: (l) => (l.differenceFils === null ? '' : format.money(l.differenceFils)),
                  },
                ]}
              />
            )}
            {close.error && (
              <p role="alert" className="text-danger">
                {errorText(close.error)}
              </p>
            )}
            {(count.status === 'submitted' || count.status === 'open') && (
              <div className="flex flex-wrap gap-3">
                <Button
                  size="lg"
                  busy={close.isPending}
                  onClick={() => close.mutate({ params: { id }, body: { action: 'approve' } })}
                >
                  {t('count.approve')}
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => close.mutate({ params: { id }, body: { action: 'reopen' } })}
                >
                  {t('count.again')}
                </Button>
                <Button
                  size="lg"
                  variant="quiet"
                  onClick={() => close.mutate({ params: { id }, body: { action: 'cancel' } })}
                >
                  {t('count.cancel')}
                </Button>
              </div>
            )}
            {count.status === 'approved' && <p role="status">{t('count.is.approved')}</p>}
          </div>
        )}
      </QueryView>
    </>
  )
}
