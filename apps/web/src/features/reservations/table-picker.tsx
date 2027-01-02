import { type GuestPlan, type PlanTable, reservationsApi } from '@mubinflow/contracts'
import { List, Map as MapIcon, ZoomIn, ZoomOut } from 'lucide-react'
import { useState } from 'react'
import { betterTable } from '@/features/reservations/better-table'
import { stageMetres, sunAt } from '@/features/reservations/table-facts'
import { useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, ChipGroup, IconButton, Loading, useErrorText } from '@/shared/ui'
import { FloorPlan, type TableDecoration } from '@/widgets/floor-plan'
import { PictureStrip } from './picture-strip.tsx'
import { PriceTerms } from './price-terms.tsx'

export type GuestPlanTable = GuestPlan['tables'][number]

const FILTERS = ['indoor', 'outdoor', 'smoking', 'non_smoking', 'accessible', 'view', 'bar'] as const
type Filter = (typeof FILTERS)[number]

/** Filters of one kind widen each other ("inside or outside"); different kinds narrow. */
export function matches(
  table: Pick<GuestPlanTable, 'features' | 'kind'>,
  area: { outdoor: boolean; smoking: boolean },
  chosen: readonly Filter[],
): boolean {
  const pair = (a: Filter, b: Filter, value: boolean) =>
    chosen.includes(a) === chosen.includes(b) || chosen.includes(value ? a : b)
  return (
    pair('outdoor', 'indoor', area.outdoor) &&
    pair('smoking', 'non_smoking', area.smoking) &&
    (!chosen.includes('accessible') || table.features.includes('accessible')) &&
    (!chosen.includes('view') || table.features.includes('view')) &&
    (!chosen.includes('bar') || table.features.includes('bar') || table.kind === 'bar_seat')
  )
}

/**
 * The venue's own plan at one time, and the same tables as a list for small screens and screen readers. Choosing a
 * free table shows what it looks like and what it costs; the caller decides what taking it does.
 */
export function TablePicker({
  branchId,
  date,
  time,
  partySize,
  token,
  holdKey,
  takenId,
  busy,
  onTake,
}: {
  branchId: string
  date: string
  time: string
  partySize: number
  token?: string | undefined
  holdKey?: string | undefined
  /** The table already taken, if any. */
  takenId?: string | undefined
  busy?: boolean
  onTake: (table: GuestPlanTable, plan: GuestPlan) => void
}) {
  const t = useT('reservations')
  const format = useFormat()
  const localName = useLocalName()
  const errorText = useErrorText('reservations')
  const { lang } = useI18n()
  const [view, setView] = useState<'plan' | 'list'>('plan')
  const [areaId, setAreaId] = useState('')
  const [filters, setFilters] = useState<Filter[]>([])
  const [open, setOpen] = useState<string>()
  const [zoom, setZoom] = useState(1)
  const plan = useApi(reservationsApi.onlinePlan, {
    params: { branchId },
    query: { date, time, partySize, ...(token ? { token } : {}), ...(holdKey ? { holdKey } : {}) },
    every: 15_000,
  })
  if (plan.error)
    return (
      <p role="alert" className="text-danger">
        {errorText(plan.error)}
      </p>
    )
  if (!plan.data) return <Loading />
  const data = plan.data
  const areaOf = new Map(data.areas.map((a) => [a.id, a]))
  const fits = (x: GuestPlanTable) => {
    const area = areaOf.get(x.areaId)
    return !!area && matches(x, area, filters)
  }
  const area = areaOf.get(areaId) ?? data.areas[0]
  const table = data.tables.find((x) => x.id === open)
  const state = (x: GuestPlanTable) => t(`plan.status.${x.status}`)
  const where = (x: GuestPlanTable) => {
    const area = areaOf.get(x.areaId)
    return area
      ? [
          t(area.outdoor ? 'plan.filter.outdoor' : 'plan.filter.indoor'),
          t(area.smoking ? 'plan.filter.smoking' : 'plan.filter.non_smoking'),
        ]
      : []
  }
  // Sun or shade at the hour asked for, and how loud it is there.
  const comfort = (a: (typeof data.areas)[number]) => {
    const sun = sunAt(a, data.time)
    return [
      ...(sun === null ? [] : [t(sun ? 'plan.sun' : 'plan.shade', { time: format.time(data.at) })]),
      ...(a.noise ? [t(`plan.noise.${a.noise}`)] : []),
    ]
  }
  const facts = (x: GuestPlanTable) => {
    const a = areaOf.get(x.areaId)
    if (!a) return []
    const far = stageMetres(x, a.room.elements)
    return [...comfort(a), ...(far === null ? [] : [t('plan.stage', { count: far })])]
  }
  const describe = (x: GuestPlanTable) =>
    [
      t('plan.seats', { count: x.seats }),
      state(x),
      ...where(x),
      x.price?.minSpendFils ? t('price.minimum', { amount: format.money(x.price.minSpendFils) }) : undefined,
    ]
      .filter(Boolean)
      .join(', ')
  const decorate = (x: PlanTable): TableDecoration => {
    const own = data.tables.find((y) => y.id === x.id)
    if (!own) return {}
    const wanted = fits(own)
    return {
      tone:
        !wanted || own.status === 'taken' || own.status === 'too_small'
          ? 'off'
          : own.status === 'call'
            ? 'warn'
            : own.id === takenId
              ? 'brand'
              : 'neutral',
      // On the table itself: how many it holds, and its minimum spend or why it cannot be had.
      badge: wanted ? t('plan.seats', { count: own.seats }) : '',
      extra: !wanted
        ? undefined
        : own.status !== 'free'
          ? state(own)
          : own.price?.minSpendFils
            ? t('plan.min_short', { amount: format.number(Math.round(own.price.minSpendFils / 100)) })
            : state(own),
      description: describe(own),
      unavailable: !wanted || own.status !== 'free',
    }
  }
  const better = data.offerBetter ? betterTable(data.tables.filter(fits), takenId ?? null) : null
  const show = (x: GuestPlanTable) => {
    setAreaId(x.areaId)
    setOpen(x.id)
  }
  const panel = table && (
    <section
      aria-label={t('plan.table', { name: table.name })}
      className="grid gap-3 rounded-card border border-brand bg-surface p-4"
    >
      <h3 className="text-lg font-semibold">
        {t('plan.table', { name: table.name })}
        <span className="ms-2 text-base font-normal text-ink-soft">
          {localName(areaOf.get(table.areaId) ?? { name: '', nameAr: null })}
        </span>
      </h3>
      <p>
        {t('plan.seats', { count: table.seats })} · {state(table)}
      </p>
      {facts(table).length > 0 && <p data-testid="table-facts">{facts(table).join(' · ')}</p>}
      {table.joins.length > 0 && <p>{t('plan.joins', { names: table.joins.join(t('list_comma')) })}</p>}
      {table.features.length > 0 && (
        <p className="text-ink-soft">
          {table.features.map((f) => t(`plan.feature.${f}`)).join(t('list_comma'))}
        </p>
      )}
      <PictureStrip
        pictures={data.pictures.filter((p) => p.subjectId === table.id || p.subjectId === table.areaId)}
      />
      {table.price && <PriceTerms price={table.price} />}
      {table.ageAsk && <p className="text-warn">{t('plan.age', { age: table.ageAsk })}</p>}
      {table.status === 'free' ? (
        <Button size="lg" busy={busy ?? false} onClick={() => onTake(table, data)}>
          {takenId === table.id ? t('plan.taken_by_you') : t('plan.take', { name: table.name })}
        </Button>
      ) : (
        <p role="status">{t(`plan.why.${table.status}`)}</p>
      )}
      <Button variant="quiet" onClick={() => setOpen(undefined)}>
        {t('plan.close')}
      </Button>
    </section>
  )

  return (
    <div className="grid gap-3">
      <PictureStrip pictures={data.pictures.filter((p) => p.subject === 'venue')} />
      <ChipGroup
        label={t('plan.filters')}
        value={filters}
        onChange={(next) => setFilters(next as Filter[])}
        options={FILTERS.map((f) => ({ value: f, label: t(`plan.filter.${f}`) }))}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={view === 'plan' ? 'primary' : 'secondary'}
          aria-pressed={view === 'plan'}
          icon={<MapIcon className="size-4" aria-hidden />}
          onClick={() => setView('plan')}
        >
          {t('plan.map')}
        </Button>
        <Button
          variant={view === 'list' ? 'primary' : 'secondary'}
          aria-pressed={view === 'list'}
          icon={<List className="size-4" aria-hidden />}
          onClick={() => setView('list')}
        >
          {t('plan.list')}
        </Button>
        {view === 'plan' && (
          <>
            <IconButton label={t('plan.smaller')} onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))}>
              <ZoomOut className="size-4" aria-hidden />
            </IconButton>
            <IconButton label={t('plan.larger')} onClick={() => setZoom((z) => Math.min(2, z + 0.2))}>
              <ZoomIn className="size-4" aria-hidden />
            </IconButton>
          </>
        )}
      </div>
      {view === 'plan' && area ? (
        <>
          {data.areas.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {data.areas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={a.id === area.id}
                  onClick={() => setAreaId(a.id)}
                  className={cx(
                    'min-h-11 rounded-full border px-4 font-medium',
                    a.id === area.id ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
                  )}
                >
                  {localName(a)}
                </button>
              ))}
            </div>
          )}
          <p className="text-sm text-ink-soft" data-testid="area-facts">
            {[
              area.outdoor ? t('plan.filter.outdoor') : t('plan.filter.indoor'),
              area.smoking ? t('plan.filter.smoking') : t('plan.filter.non_smoking'),
              ...comfort(area),
            ].join(' · ')}
          </p>
          <FloorPlan
            label={t('plan.of', { name: localName(area) })}
            tables={data.tables
              .filter((x) => x.areaId === area.id)
              .map((x) => ({
                ...x,
                branchId,
                areaName: area.name,
                areaNameAr: area.nameAr,
                minSeats: 1,
                smoking: area.smoking,
                outdoor: area.outdoor,
                combinesWith: [],
              }))}
            room={area.room}
            zoom={zoom}
            elementLabel={(e) => t(`plan.element.${e.kind}`)}
            selectedIds={[open ?? takenId ?? '']}
            onSelect={(x) => setOpen(x.id)}
            decorate={decorate}
          />
        </>
      ) : (
        <ul className="grid gap-2" aria-label={t('plan.list')}>
          {data.tables.filter(fits).map((x) => (
            <li key={x.id}>
              <button
                type="button"
                data-choice={x.name}
                aria-pressed={open === x.id}
                onClick={() => setOpen(x.id)}
                className={cx(
                  'flex min-h-14 w-full flex-wrap items-center justify-between gap-2 rounded-control border px-3 text-start',
                  x.status === 'free' ? 'border-line bg-surface' : 'border-line bg-sunken text-ink-soft',
                  open === x.id && 'border-brand ring-2 ring-brand',
                )}
              >
                <span className="font-semibold">{t('plan.table', { name: x.name })}</span>
                <span className="text-sm" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                  {localName(areaOf.get(x.areaId) ?? { name: '', nameAr: null })} · {describe(x)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {panel}
      {better && better.id !== open && (
        <div
          className="grid gap-2 rounded-card border border-brand bg-brand-soft p-3"
          data-testid="better-table"
        >
          <p>
            {t('plan.better', {
              name: better.name,
              amount: format.money(better.price?.minSpendFils ?? 0),
            })}
          </p>
          <Button variant="secondary" onClick={() => show(better)}>
            {t('plan.better_see', { name: better.name })}
          </Button>
        </div>
      )}
    </div>
  )
}
