import {
  type AvailabilityState,
  catalogApi,
  type SetAvailability,
  type StockFollowRow,
} from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  IconButton,
  QueryView,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { MarketPrices } from './market.tsx'
import { StockList, StockSettings, stockRefreshes, useStockReason } from './stock.tsx'

interface Row {
  id: string
  target: { itemId: string } | { optionId: string }
  name: string
  group: string
  countable: boolean
  state: AvailabilityState
}

const refreshes = stockRefreshes

export default function SoldOutPage() {
  const t = useT('catalog')
  const localName = useLocalName()
  const { branch, can } = useSession()
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('items')
  const board = useApi(catalogApi.availability, { live: ['catalog'] })
  const query = search.trim().toLowerCase()
  const matches = (x: { name: string; nameAr: string | null }) =>
    `${x.name} ${x.nameAr ?? ''}`.toLowerCase().includes(query)

  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('soldOut.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-6xl gap-4 p-4">
          <header className="flex flex-wrap items-center gap-3">
            <div className="flex-1">
              <p className="text-ink-soft">{localName(branch)}</p>
            </div>
            <TextField
              className="w-full sm:w-72"
              label={t('common:search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </header>
          {can('catalog.manage_prices') && <MarketPrices />}
          <QueryView query={board}>
            {(data) => {
              const items: Row[] = data.items.filter(matches).map((i) => ({
                id: i.itemId,
                target: { itemId: i.itemId },
                name: localName(i),
                group: localName({ name: i.sectionName, nameAr: i.sectionNameAr }),
                countable: i.soldBy !== 'weight',
                state: i.state,
              }))
              const options: Row[] = data.options.filter(matches).map((o) => ({
                id: o.optionId,
                target: { optionId: o.optionId },
                name: localName(o),
                group: localName({ name: o.groupName, nameAr: o.groupNameAr }),
                countable: true,
                state: o.state,
              }))
              if (data.items.length === 0) {
                return <EmptyState title={t('soldOut.empty')} body={t('soldOut.empty_body')} />
              }
              return (
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { key: 'items', label: t('soldOut.dishes'), content: <Tiles rows={items} /> },
                    { key: 'options', label: t('soldOut.options'), content: <Tiles rows={options} /> },
                    { key: 'stock', label: t('stockFollow.tab'), content: <StockList /> },
                  ]}
                />
              )
            }}
          </QueryView>
          {can('catalog.manage_menu') && <StockSettings />}
        </div>
      </div>
    </div>
  )
}

function Tiles({ rows }: { rows: Row[] }) {
  const t = useT('catalog')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const [more, setMore] = useState<Row | null>(null)
  const set = useAction(catalogApi.setAvailability, { refreshes })
  const follow = useApi(catalogApi.stockFollow, { live: ['catalog'] })
  const reason = useStockReason()
  const stockOf = new Map((follow.data ?? []).map((r) => [r.itemId ?? r.optionId, r]))
  const send = (body: Partial<SetAvailability> & { action: SetAvailability['action'] }, row: Row) =>
    set.mutate(
      { body: { ...row.target, ...body } },
      { onSuccess: () => setMore(null), onError: (e) => toast('error', errorText(e)) },
    )
  if (rows.length === 0) return <p className="text-ink-soft">{t('soldOut.none_found')}</p>
  // What is off comes first: that is what someone came to switch back.
  const order = { sold_out: 0, counting: 1, available: 2 }
  const sorted = [...rows].sort((a, b) => order[a.state.status] - order[b.state.status])
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((row) => {
          const out = row.state.status === 'sold_out'
          return (
            <li
              key={row.id}
              aria-label={row.name}
              className={cx(
                'grid content-between gap-3 rounded-card border-2 p-4',
                out ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
              )}
            >
              <div>
                <p className="text-lg font-semibold">{row.name}</p>
                <p className="text-ink-soft">{row.group}</p>
                <p className="mt-1 flex min-h-7 flex-wrap items-center gap-2">
                  {out && (
                    <Badge tone="warn">
                      {t(row.state.byStock ? 'soldOut.by_stock' : 'soldOut.sold_out')}
                    </Badge>
                  )}
                  {row.state.status === 'counting' && (
                    <Badge tone="info">{t('soldOut.left', { count: row.state.remaining ?? 0 })}</Badge>
                  )}
                  {row.state.until && (
                    <span className="text-sm">
                      {t('soldOut.until', { time: format.dateTime(row.state.until) })}
                    </span>
                  )}
                </p>
              </div>
              {row.state.byStock && stockOf.has(row.id) && (
                <p className="text-sm">{reason(stockOf.get(row.id) as StockFollowRow)}</p>
              )}
              <div className="flex gap-2">
                <Button
                  size="lg"
                  className="flex-1"
                  variant={out ? 'primary' : 'secondary'}
                  onClick={() => send({ action: out ? 'available' : 'sold_out', for: 'today' }, row)}
                >
                  {out ? t('soldOut.back') : t('soldOut.mark')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => setMore(row)}>
                  {t('soldOut.more')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {more && <More row={more} busy={set.isPending} onSend={send} onClose={() => setMore(null)} />}
    </>
  )
}

function More({
  row,
  busy,
  onSend,
  onClose,
}: {
  row: Row
  busy: boolean
  onSend: (body: Partial<SetAvailability> & { action: SetAvailability['action'] }, row: Row) => void
  onClose: () => void
}) {
  const t = useT('catalog')
  const [count, setCount] = useState(row.state.remaining ?? 5)
  const [until, setUntil] = useState('')
  const { can } = useSession()
  const stock = useApi(catalogApi.stockFollow)
  const follows = useAction(catalogApi.neverFollowStock, { refreshes: stockRefreshes })
  const never = (stock.data ?? []).some((r) => r.itemId === row.id && r.never)
  return (
    <Dialog open onClose={onClose} title={row.name}>
      <div className="grid gap-6">
        {row.countable && (
          <section className="grid gap-3">
            <h3 className="font-semibold">{t('soldOut.count_title')}</h3>
            <div className="flex items-center gap-3">
              <IconButton
                label={t('soldOut.less')}
                size="lg"
                className="border border-line"
                onClick={() => setCount(Math.max(0, count - 1))}
              >
                <Minus className="size-6" aria-hidden />
              </IconButton>
              <output className="w-16 text-center text-3xl font-semibold num">{count}</output>
              <IconButton
                label={t('soldOut.add')}
                size="lg"
                className="border border-line"
                onClick={() => setCount(count + 1)}
              >
                <Plus className="size-6" aria-hidden />
              </IconButton>
              <Button
                size="lg"
                className="flex-1"
                busy={busy}
                onClick={() => onSend({ action: 'count', remaining: count, for: 'today' }, row)}
              >
                {t('soldOut.count')}
              </Button>
            </div>
          </section>
        )}
        <section className="grid gap-3">
          <h3 className="font-semibold">{t('soldOut.longer')}</h3>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => onSend({ action: 'sold_out', for: 'manual' }, row)}
          >
            {t('soldOut.manual')}
          </Button>
          <div className="flex items-end gap-3">
            <TextField
              className="flex-1"
              label={t('soldOut.until_label')}
              type="datetime-local"
              dir="ltr"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
            <Button
              size="lg"
              variant="secondary"
              disabled={!until}
              // The venue's clock is UAE time, whatever the device says.
              onClick={() => onSend({ action: 'sold_out', for: 'until', until: `${until}:00+04:00` }, row)}
            >
              {t('soldOut.until_button')}
            </Button>
          </div>
        </section>
        {'itemId' in row.target && can('catalog.manage_menu') && (
          <Toggle
            label={t('stockFollow.never')}
            checked={never}
            onChange={(next) => follows.mutate({ params: { id: row.id }, body: { never: next } })}
          />
        )}
        {row.state.status !== 'available' && (
          <Button size="lg" onClick={() => onSend({ action: 'available' }, row)}>
            {t('soldOut.back')}
          </Button>
        )}
      </div>
    </Dialog>
  )
}
