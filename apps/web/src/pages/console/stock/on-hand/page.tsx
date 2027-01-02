import { type StockRow, stockApi } from '@mubinflow/contracts'
import { newId, toMilli } from '@mubinflow/core'
import { FileUp, Plus, Warehouse } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { Can, useSession } from '@/entities/session'
import { IngredientForm } from '@/features/stock/ingredient-form'
import { RecipeEditor } from '@/features/stock/recipe-editor'
import { QtyField, unitPrice, useUnits } from '@/features/stock/units'
import { YieldTest } from '@/features/stock/yield-test'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  ImportDialog,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Cost of one unit people think in: per kg, per litre or per piece. */
export default function StockPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const [filter, setFilter] = useState(search.get('show') ?? 'all')
  const [text, setText] = useState('')
  const [dialog, setDialog] = useState<'add' | 'import' | 'places' | null>(null)
  const stock = useApi(stockApi.list, { live: ['stock'] })
  const open = search.get('item')
  const costs = can('stock.view_cost')
  const manage = can('stock.manage')
  const venue = useVenueLink()
  const today = new Date().toISOString().slice(0, 10)
  const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
  const expiring = (r: StockRow) => r.nextExpiry !== null && r.nextExpiry <= soon
  const perUnit = (r: StockRow) =>
    r.unitCostMicro === null
      ? ''
      : t(`per.${r.baseUnit}`, { amount: format.money(unitPrice(r.unitCostMicro, r.baseUnit)) })
  const status = (r: StockRow) => (
    <span className="flex flex-wrap gap-1">
      {r.blockedQty > 0 && (
        <Badge tone="danger">{t('flag.blocked_qty', { qty: format.qty(r.blockedQty, r.baseUnit) })}</Badge>
      )}
      {r.toFix && <Badge tone="warn">{t('flag.to_fix')}</Badge>}
      {r.low && <Badge tone="warn">{t('flag.low')}</Badge>}
      {expiring(r) && (
        <Badge tone={r.nextExpiry && r.nextExpiry < today ? 'danger' : 'warn'}>
          {t('flag.expires', { date: format.date(r.nextExpiry ?? '') })}
        </Badge>
      )}
    </span>
  )

  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          <>
            <Can permission="stock.manage">
              <Button
                variant="secondary"
                icon={<Warehouse className="size-4" aria-hidden />}
                onClick={() => setDialog('places')}
              >
                {t('places.title')}
              </Button>
              <Button
                variant="secondary"
                icon={<FileUp className="size-4" aria-hidden />}
                onClick={() => setDialog('import')}
              >
                {t('import.button')}
              </Button>
            </Can>
            <ExportButton
              fileName="stock"
              rows={stock.data ?? []}
              columns={[
                { header: t('ingredient.name'), value: name },
                { header: t('ingredient.category'), value: (r) => t(`category.${r.category}`) },
                { header: t('list.on_hand'), kind: 'number', value: (r) => r.onHandQty / 1_000 },
                { header: t('ingredient.unit'), value: (r) => t(`base.${r.baseUnit}`) },
                {
                  header: t('list.level'),
                  kind: 'number',
                  value: (r) => (r.reorderQty === null ? null : r.reorderQty / 1_000),
                },
                ...(costs
                  ? [{ header: t('list.value'), kind: 'money' as const, value: (r: StockRow) => r.valueFils }]
                  : []),
              ]}
            />
            <PrintButton />
            <Can permission="stock.manage">
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setDialog('add')}>
                {t('ingredient.add')}
              </Button>
            </Can>
          </>
        }
      />
      <QueryView query={stock}>
        {(all) => {
          const rows = all.filter((r) => r.status === 'active')
          const pick = {
            all: () => true,
            low: (r: StockRow) => r.low,
            fix: (r: StockRow) => r.toFix,
            expiring,
          } as const
          const shown = (filter === 'all' ? all : rows.filter(pick[filter as keyof typeof pick])).filter(
            (r) => `${r.name} ${r.nameAr ?? ''}`.toLowerCase().includes(text.toLowerCase()),
          )
          if (all.length === 0) {
            return (
              <EmptyState
                title={t('empty.title')}
                body={t('empty.body')}
                action={
                  manage ? <Button onClick={() => setDialog('add')}>{t('ingredient.add')}</Button> : undefined
                }
              />
            )
          }
          return (
            <>
              {manage && !venue && <NeedsDecision />}
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                <Stat label={t('stat.low')} value={rows.filter((r) => r.low).length} />
                <Stat
                  label={t('stat.fix')}
                  value={rows.filter((r) => r.toFix).length}
                  note={t('stat.fix_note')}
                />
                {costs ? (
                  <Stat
                    label={t('stat.value')}
                    value={format.money(rows.reduce((s, r) => s + (r.valueFils ?? 0), 0))}
                  />
                ) : (
                  <Stat label={t('stat.items')} value={rows.length} />
                )}
              </div>
              <div className="mb-4 flex flex-wrap items-end gap-4" data-no-print>
                <TextField
                  className="w-full sm:w-64"
                  label={t('common:search')}
                  hideLabel
                  placeholder={t('common:search')}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <ChipGroup
                  label={t('list.show')}
                  value={[filter]}
                  onChange={(v) => setFilter(v.at(-1) ?? 'all')}
                  options={['all', 'low', 'fix', 'expiring'].map((f) => ({
                    value: f,
                    label: t(`filter.${f}`),
                  }))}
                />
              </div>
              <Table
                caption={t('title')}
                rows={shown}
                rowKey={(r) => r.id}
                onOpen={(r) => setSearch({ item: r.id })}
                columns={[
                  {
                    key: 'name',
                    header: t('ingredient.name'),
                    cell: (r) => (
                      <span className="grid gap-1">
                        <span>{name(r)}</span>
                        {status(r)}
                      </span>
                    ),
                  },
                  {
                    key: 'qty',
                    header: t('list.on_hand'),
                    align: 'end',
                    cell: (r) => <bdi>{format.qty(r.onHandQty, r.baseUnit)}</bdi>,
                  },
                  {
                    key: 'level',
                    header: t('list.level'),
                    align: 'end',
                    optional: true,
                    cell: (r) =>
                      r.reorderQty === null ? '' : <bdi>{format.qty(r.reorderQty, r.baseUnit)}</bdi>,
                  },
                  ...(costs
                    ? [
                        {
                          key: 'unit',
                          header: t('list.cost'),
                          align: 'end' as const,
                          optional: true,
                          cell: perUnit,
                        },
                        {
                          key: 'value',
                          header: t('list.value'),
                          align: 'end' as const,
                          optional: true,
                          cell: (r: StockRow) => (r.valueFils === null ? '' : format.money(r.valueFils)),
                        },
                      ]
                    : []),
                ]}
              />
            </>
          )
        }}
      </QueryView>
      {open && <IngredientPanel id={open} onClose={() => setSearch({})} />}
      {dialog === 'add' && (
        <IngredientForm
          ingredient={null}
          onClose={() => setDialog(null)}
          onSaved={(i) => setSearch({ item: i.id })}
        />
      )}
      {dialog === 'import' && <Import onClose={() => setDialog(null)} />}
      {dialog === 'places' && <Places onClose={() => setDialog(null)} />}
    </>
  )
}

function IngredientPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const detail = useApi(stockApi.detail, { params: { id }, live: ['stock'] })
  const places = useApi(stockApi.places)
  const [tab, setTab] = useState('now')
  const [editing, setEditing] = useState(false)
  const placeName = (placeId: string) => {
    const p = places.data?.find((x) => x.id === placeId)
    return p ? name(p) : ''
  }
  const item = detail.data?.ingredient
  if (editing && item) return <IngredientForm ingredient={item} onClose={() => setEditing(false)} />
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={item ? name(item) : t('common:loading')}
      footer={
        can('stock.manage') && item ? (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            {t('ingredient.edit')}
          </Button>
        ) : undefined
      }
    >
      <QueryView query={detail}>
        {(d) => {
          const qty = (v: number) => <bdi>{format.qty(v, d.ingredient.baseUnit)}</bdi>
          const now = (
            <div className="grid gap-5">
              <p className="text-3xl font-semibold num">{qty(d.ingredient.onHandQty)}</p>
              {d.ingredient.blockedQty > 0 && (
                <p className="text-danger">
                  {t('detail.blocked', { qty: format.qty(d.ingredient.blockedQty, d.ingredient.baseUnit) })}
                </p>
              )}
              {d.ingredient.toFix && <p className="text-warn">{t('detail.to_fix')}</p>}
              <LevelForm key={d.ingredient.reorderQty ?? 'none'} detail={d} />
              <MoveForm key={d.places.map((p) => p.qty).join()} detail={d} />
              {d.places.length > 0 && (
                <Card title={t('detail.where')}>
                  <ul className="grid gap-1">
                    {d.places.map((p) => (
                      <li key={p.placeId} className="flex justify-between gap-3">
                        <span>{placeName(p.placeId)}</span>
                        {qty(p.qty)}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {d.batches.length > 0 && (
                <Card title={t('detail.batches')}>
                  <ul className="grid gap-1">
                    {d.batches.map((b) => (
                      <li key={b.id} className="flex flex-wrap justify-between gap-3">
                        <span>
                          <bdi>{b.code ?? t('detail.no_code')}</bdi>
                          {b.expiresOn && (
                            <span className="text-ink-soft">
                              {' '}
                              {t('flag.expires', { date: format.date(b.expiresOn) })}
                            </span>
                          )}{' '}
                          {b.blocked && <Badge tone="danger">{t('flag.blocked')}</Badge>}
                        </span>
                        {qty(b.qty)}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {d.usedIn.length > 0 && (
                <p>
                  <span className="text-ink-soft">{t('detail.used_in')} </span>
                  {d.usedIn.map(name).join(t('list.comma'))}
                </p>
              )}
            </div>
          )
          return (
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { key: 'now', label: t('detail.now'), content: now },
                ...(d.ingredient.kind === 'prepared'
                  ? [
                      {
                        key: 'recipe',
                        label: t('detail.recipe'),
                        content: <RecipeEditor kind="prep" id={id} />,
                      },
                    ]
                  : []),
                ...(d.ingredient.kind === 'bought'
                  ? [{ key: 'yield', label: t('yield.tab'), content: <YieldTest item={d.ingredient} /> }]
                  : []),
                {
                  key: 'history',
                  label: t('detail.history'),
                  content:
                    d.movements.length === 0 ? (
                      <EmptyState title={t('detail.no_history')} />
                    ) : (
                      <ul className="grid gap-2">
                        {d.movements.map((m) => (
                          <li key={m.id} className="flex justify-between gap-3 border-b border-line pb-2">
                            <span>
                              {t(`movement.${m.kind}`)}
                              <span className="block text-sm text-ink-soft">
                                {format.dateTime(m.at)} {m.note}
                              </span>
                            </span>
                            <bdi dir="ltr" className="num">
                              {m.qty > 0 ? '+' : ''}
                              {format.qty(m.qty, d.ingredient.baseUnit)}
                            </bdi>
                          </li>
                        ))}
                      </ul>
                    ),
                },
                ...(can('stock.view_cost')
                  ? [
                      {
                        key: 'prices',
                        label: t('detail.prices'),
                        content:
                          d.prices.length === 0 ? (
                            <EmptyState title={t('detail.no_prices')} body={t('detail.no_prices_body')} />
                          ) : (
                            <ul className="grid gap-2">
                              {d.prices.map((p) => (
                                <li
                                  key={p.id}
                                  className="flex justify-between gap-3 border-b border-line pb-2"
                                >
                                  <span>
                                    {p.supplierName ?? t('movement.opening')}
                                    <span className="block text-sm text-ink-soft">{format.date(p.date)}</span>
                                  </span>
                                  <span className="num">
                                    {t(`per.${d.ingredient.baseUnit}`, {
                                      amount: format.money(unitPrice(p.unitCostMicro, d.ingredient.baseUnit)),
                                    })}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ),
                      },
                    ]
                  : []),
              ]}
            />
          )
        }}
      </QueryView>
    </Dialog>
  )
}

function LevelForm({ detail }: { detail: import('@mubinflow/contracts').IngredientDetail }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const places = useApi(stockApi.places)
  const item = detail.ingredient
  const [level, setLevel] = useState(item.reorderQty)
  const [place, setPlace] = useState(item.placeId ?? '')
  const save = useAction(stockApi.saveLevel, {
    refreshes: [stockApi.list, stockApi.detail],
    onDone: () => toast('done', t('common:saved')),
  })
  const send = (reorderQty: number | null) =>
    save.mutate({
      params: { id: item.id },
      body: { reorderQty, leadDays: item.leadDays, placeId: place || null },
    })
  if (!can('stock.manage')) return null
  return (
    <div className="grid gap-3 rounded-card border border-line p-4">
      <QtyField label={t('level.label')} value={level} units={units(item)} onChange={setLevel} />
      <p className="text-sm text-ink-soft">{t('level.hint')}</p>
      {detail.suggestedReorderQty > 0 && (
        <p className="text-sm">
          {t('level.suggestion', {
            daily: format.qty(detail.dailyUseQty, item.baseUnit),
            days: item.leadDays,
            level: format.qty(detail.suggestedReorderQty, item.baseUnit),
          })}{' '}
          <button
            type="button"
            className="font-medium text-brand underline"
            onClick={() => setLevel(detail.suggestedReorderQty)}
          >
            {t('level.use')}
          </button>
        </p>
      )}
      {(places.data?.length ?? 0) > 1 && (
        <label className="grid gap-1.5 text-sm font-medium">
          {t('level.place')}
          <select
            className="h-11 rounded-control border border-line bg-surface px-3"
            value={place}
            onChange={(e) => setPlace(e.target.value)}
          >
            <option value="">{t('level.any_place')}</option>
            {places.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {name(p)}
              </option>
            ))}
          </select>
        </label>
      )}
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Button className="justify-self-start" busy={save.isPending} onClick={() => send(level)}>
        {t('level.save')}
      </Button>
    </div>
  )
}

function Places({ onClose }: { onClose: () => void }) {
  const t = useT('stock')
  const places = useApi(stockApi.places)
  const [text, setText] = useState('')
  const toast = useToast()
  const errorText = useErrorText('stock')
  const save = useAction(stockApi.savePlace, { refreshes: [stockApi.places], onDone: () => setText('') })
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const add = () =>
    text.trim() && save.mutate({ params: { id: newId() }, body: { name: text.trim(), nameAr: null } }, failed)
  const name = useLocalName()
  return (
    <Dialog open onClose={onClose} title={t('places.title')} description={t('places.intro')}>
      <ul className="mb-4 grid gap-1">
        {places.data?.map((p) => (
          <li
            key={p.id}
            className="flex flex-wrap items-end justify-between gap-2 rounded-control bg-sunken px-3 py-2"
          >
            <span>{name(p)}</span>
            <SelectField
              label={t('places.keeps')}
              value={p.keeps}
              onChange={(e) =>
                save.mutate(
                  {
                    params: { id: p.id },
                    body: { name: p.name, nameAr: p.nameAr, keeps: e.target.value as typeof p.keeps },
                  },
                  failed,
                )
              }
              options={(['any', 'pork', 'alcohol'] as const).map((k) => ({
                value: k,
                label: t(`places.keeps_${k}`),
              }))}
            />
          </li>
        ))}
      </ul>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <TextField
          className="flex-1"
          label={t('places.new')}
          placeholder={t('places.example')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" busy={save.isPending}>
          {t('common:add')}
        </Button>
      </form>
    </Dialog>
  )
}

const UNIT_WORDS: Record<string, 'g' | 'kg' | 'ml' | 'l' | 'pc' | 'dozen'> = {
  g: 'g',
  gram: 'g',
  kg: 'kg',
  كغ: 'kg',
  غ: 'g',
  ml: 'ml',
  مل: 'ml',
  l: 'l',
  ltr: 'l',
  liter: 'l',
  litre: 'l',
  لتر: 'l',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  حبة: 'pc',
  dozen: 'dozen',
  درزن: 'dozen',
}

function Import({ onClose }: { onClose: () => void }) {
  const t = useT('stock')
  const toast = useToast()
  const errorText = useErrorText('stock')
  const stock = useApi(stockApi.list)
  const field = (key: string, required = false, ...guesses: string[]) => ({
    key,
    label: t(`import.${key}`),
    required,
    guesses,
  })
  const number = (text: string | undefined, row: number) => {
    if (!text?.trim()) return null
    const value = Number(text.replace(/,/g, ''))
    if (!Number.isFinite(value) || value < 0) throw new Error(t('import.bad_number', { row }))
    return value
  }
  return (
    <ImportDialog
      title={t('import.title')}
      hint={t('import.hint')}
      onClose={onClose}
      fields={[
        field('name', true, 'name', 'ingredient', 'item', 'المكون'),
        field('unit', true, 'unit', 'uom', 'الوحدة'),
        field('nameAr', false, 'arabic name', 'name ar'),
        field('category', false, 'category', 'الفئة'),
        field('openingQty', false, 'quantity', 'qty', 'opening stock', 'الكمية'),
        field('openingPrice', false, 'price', 'unit price', 'cost', 'السعر'),
        field('reorderLevel', false, 'reorder level', 'minimum', 'level'),
        field('usablePercent', false, 'usable %', 'yield'),
      ]}
      onImport={async (sheet) => {
        const rows = sheet.map((r, i) => {
          const unit = UNIT_WORDS[(r.unit ?? '').trim().toLowerCase()]
          if (!r.name?.trim()) throw new Error(t('import.no_name', { row: i + 2 }))
          if (!unit) throw new Error(t('import.bad_unit', { row: i + 2, unit: r.unit ?? '' }))
          // Check that the quantity fits before anything is sent.
          if (r.openingQty?.trim()) toMilli(number(r.openingQty, i + 2) ?? 0, unit)
          const category = (r.category ?? '').trim().toLowerCase()
          return {
            name: r.name.trim(),
            nameAr: r.nameAr || null,
            unit,
            ...(category && CATEGORIES.includes(category) ? { category: category as 'other' } : {}),
            openingQty: number(r.openingQty, i + 2),
            openingPrice: number(r.openingPrice, i + 2),
            reorderLevel: number(r.reorderLevel, i + 2),
            usablePercent: number(r.usablePercent, i + 2),
          }
        })
        try {
          const done = await call(stockApi.importRows, { body: { rows } })
          toast('done', t('import.done', done))
          await stock.refetch()
        } catch (error) {
          throw new Error(errorText(error))
        }
      }}
    />
  )
}

const CATEGORIES = [
  'meat',
  'poultry',
  'seafood',
  'dairy',
  'vegetables',
  'fruit',
  'dry',
  'bakery',
  'drinks',
  'alcohol',
  'shisha',
  'packaging',
  'smallware',
  'uniform',
  'cleaning',
  'other',
]

/** Something was changed twice or exists twice: one line that leads to the choice. */
function NeedsDecision() {
  const t = useT('stock')
  const open = useApi(stockApi.decisions, { live: ['stock'] })
  const count = open.data
    ? open.data.recipes.length + open.data.ingredients.length + open.data.doubles.length
    : 0
  if (count === 0) return null
  return (
    <Link
      to="/stock/decide"
      className="mb-4 flex min-h-14 items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 focus-visible:outline-3 focus-visible:outline-brand"
    >
      <span className="font-medium text-warn">{t('decide.banner', { count })}</span>
      <span className="text-brand underline">{t('decide.look')}</span>
    </Link>
  )
}

/** Shown once there is something in one store room and another to take it to. */
function MoveForm({ detail }: { detail: import('@mubinflow/contracts').IngredientDetail }) {
  const t = useT('stock')
  const name = useLocalName()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const places = useApi(stockApi.places)
  const item = detail.ingredient
  const holding = detail.places.filter((p) => p.qty > 0)
  const [from, setFrom] = useState(holding[0]?.placeId ?? '')
  const [to, setTo] = useState('')
  const [qty, setQty] = useState<number | null>(null)
  const move = useAction(stockApi.movePlace, {
    refreshes: [stockApi.list, stockApi.detail],
    onDone: () => {
      setQty(null)
      toast('done', t('common:saved'))
    },
  })
  if (!can('stock.count') || holding.length === 0 || (places.data?.length ?? 0) < 2) return null
  const options = (places.data ?? []).map((p) => ({ value: p.id, label: name(p) }))
  return (
    <div className="grid gap-3 rounded-card border border-line p-4">
      <h3 className="font-semibold">{t('move.title')}</h3>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label={t('move.from')}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          options={options.filter((o) => holding.some((h) => h.placeId === o.value))}
        />
        <SelectField
          label={t('move.to')}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder={t('recipe.choose')}
          options={options.filter((o) => o.value !== from)}
        />
      </div>
      <QtyField label={t('move.qty')} value={qty} units={units(item)} onChange={setQty} />
      {move.error && (
        <p role="alert" className="text-danger">
          {errorText(move.error)}
        </p>
      )}
      <Button
        className="justify-self-start"
        disabled={!from || !to || !qty}
        busy={move.isPending}
        onClick={() =>
          move.mutate({ body: { ingredientId: item.id, fromPlaceId: from, toPlaceId: to, qty: qty ?? 0 } })
        }
      >
        {t('move.save')}
      </Button>
    </div>
  )
}
