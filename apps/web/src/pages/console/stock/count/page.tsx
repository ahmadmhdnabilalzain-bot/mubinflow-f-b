import { type Count, type CountLine, stockApi } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { QtyField, useUnits } from '@/features/stock/units'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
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
          <Button size="lg" busy={start.isPending} onClick={() => start.mutate({ body: { kind: 'daily' } })}>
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

/** One shelf at a time, on a phone. Every entry is saved as soon as the field is left, so a pause loses nothing. */
function Sheet({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const errorText = useErrorText('stock')
  const sheet = useApi(stockApi.countSheet, { params: { id }, live: ['stock.count'] })
  const [place, setPlace] = useState('')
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
        {({ count, places, lines }) => {
          const used = places.filter((p) => lines.some((l) => l.placeId === p.id))
          const chosen = used.find((p) => p.id === place)?.id ?? used[0]?.id ?? ''
          return (
            <div className="grid gap-4">
              {used.length > 1 && (
                <ChipGroup
                  label={t('count.shelf')}
                  value={[chosen]}
                  onChange={(v) => setPlace(v.at(-1) ?? chosen)}
                  options={used.map((p) => ({ value: p.id, label: name(p) }))}
                />
              )}
              <p className="text-ink-soft" role="status">
                {t('count.progress', { done: count.counted, total: count.lines })}
              </p>
              <ul className="grid gap-3">
                {lines
                  .filter((l) => l.placeId === chosen)
                  .map((l) => (
                    <Shelf key={`${l.ingredientId}:${l.placeId}`} countId={id} line={l} />
                  ))}
              </ul>
              {submit.error && (
                <p role="alert" className="text-danger">
                  {errorText(submit.error)}
                </p>
              )}
              <Button
                size="lg"
                busy={submit.isPending}
                disabled={count.counted === 0}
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

function Shelf({ countId, line }: { countId: string; line: CountLine }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const errorText = useErrorText('stock')
  const [value, setValue] = useState(line.countedQty)
  const save = useAction(stockApi.countLine, { refreshes: [stockApi.countSheet] })
  const store = () => {
    if (value === line.countedQty && !save.isError) return
    save.mutate({
      params: { id: countId },
      body: { ingredientId: line.ingredientId, placeId: line.placeId, qty: value },
    })
  }
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-lg font-medium">{name(line)}</span>
        {line.countedQty !== null && (
          <span className="flex items-center gap-1 text-sm text-brand-strong">
            <Check className="size-4" aria-hidden />
            <bdi>{format.qty(line.countedQty, line.baseUnit)}</bdi>
          </span>
        )}
      </div>
      <QtyField
        large
        hideLabel
        label={name(line)}
        value={value}
        start={line.bottleQty ? 'bottle' : ''}
        units={units(line)}
        onChange={setValue}
        onDone={store}
      />
      {save.isError && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}{' '}
          <button type="button" className="font-medium underline" onClick={store}>
            {t('common:retry')}
          </button>
        </p>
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
