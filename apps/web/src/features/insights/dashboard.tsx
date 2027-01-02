import { type AttentionItem, insightsApi, type OwnerHome } from '@mubinflow/contracts'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronRight, CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { MissingBranches, OneBranchHere, useReach } from '@/entities/reach'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Card, ChipGroup, EmptyState, LinkButton, QueryView, SelectField, Stat } from '@/shared/ui'
import { BarList, ColumnChart } from './charts.tsx'
import { changeBp } from './format.ts'
import { ActAndAsk, BreakEvenClock, ProfitSoFar, Staff, Tonight, Yesterday } from './home-cards.tsx'
import { ThreeThings } from './three-things.tsx'
import { WhyButton } from './why.tsx'

/** The day at a glance, made for a phone held in one hand. */
export function Dashboard() {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch } = useSession()
  const everywhere = me.permissions.includes('insights.view')
  const [chosen, setBranchId] = useState(everywhere && me.branches.length > 1 ? '' : branch.id)
  // A venue's own server has one branch to show, and no other to choose.
  const here = useReach()?.here
  const branchId = here ?? chosen
  const query = useApi(insightsApi.home, {
    query: branchId ? { branchId } : {},
    live: ['tax', 'ordering', 'payments', 'notifications'],
    keepPrevious: true,
    every: 60_000,
  })
  return (
    <div className="grid gap-4 lg:max-w-4xl">
      {/* Past a handful, buttons push the day's figures off a phone: a list takes one line. */}
      <OneBranchHere />
      <MissingBranches {...(branchId ? { branchId } : {})} />
      {me.branches.length > 6 && everywhere && !here && (
        <SelectField
          label={t('common:branch')}
          className="sm:max-w-xs"
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          options={[
            { value: '', label: t('filter.all_branches') },
            ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
          ]}
        />
      )}
      {me.branches.length > 1 && me.branches.length <= 6 && everywhere && !here && (
        <ChipGroup
          label={t('common:branch')}
          value={[branchId || 'all']}
          onChange={(v) => {
            const next = v.find((x) => x !== (branchId || 'all'))
            if (next) setBranchId(next === 'all' ? '' : next)
          }}
          options={[
            { value: 'all', label: t('filter.all_branches') },
            ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
          ]}
        />
      )}
      <ThreeThings branchId={branchId} />
      <QueryView query={query}>{(home) => <Today home={home} branchId={branchId} />}</QueryView>
    </div>
  )
}

function Today({ home, branchId }: { home: OwnerHome; branchId: string }) {
  const t = useT('insights')
  const format = useFormat()
  const change = changeBp(home.salesFils, home.lastWeek.salesFils)
  const quiet = home.salesFils === 0 && home.lastWeekDayFils === 0 && !home.openTables?.orders
  return (
    <>
      <section className="rounded-card border border-line bg-surface p-5" data-testid="today">
        <p className="text-ink-soft">{t('home.sales_today')}</p>
        <p className="mt-1 text-4xl font-semibold num">
          {home.salesFils === 0 ? (
            format.money(0)
          ) : (
            <WhyButton
              why={{
                report: 'days',
                column: 'net',
                key: home.businessDay,
                from: home.businessDay,
                to: home.businessDay,
                ...(branchId ? { branchId } : {}),
              }}
              title={t('home.sales_today')}
              label={t('why.button', { amount: format.money(home.salesFils) })}
            >
              {format.money(home.salesFils)}
            </WhyButton>
          )}
        </p>
        <p className="mt-2 flex items-start gap-1 text-sm">
          {change !== null &&
            (change >= 0 ? (
              <ArrowUpRight className="size-4 shrink-0" aria-hidden />
            ) : (
              <ArrowDownRight className="size-4 shrink-0" aria-hidden />
            ))}
          <span>
            {change === null
              ? t('home.nothing_last_week')
              : t(change >= 0 ? 'home.more_than_last_week' : 'home.less_than_last_week', {
                  percent: format.percent(Math.abs(change)),
                  value: format.money(home.lastWeek.salesFils),
                })}
          </span>
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          {t('home.orders', { count: home.orders })} ·{' '}
          {t('home.day_ended_at', { value: format.money(home.lastWeekDayFils) })}
        </p>
      </section>

      <BreakEvenClock home={home} />
      <ProfitSoFar home={home} />

      {home.attention.length > 0 && <Attention items={home.attention} />}

      <Tonight home={home} />
      <Staff home={home} />
      <Yesterday home={home} />

      <div className="grid grid-cols-2 gap-3">
        {home.openTables && (
          <Stat
            label={t('home.open_tables')}
            value={format.number(home.openTables.tables)}
            note={t('home.open_value', {
              count: home.openTables.orders,
              value: format.money(home.openTables.openFils),
            })}
          />
        )}
        {home.drawers && (
          <Stat
            label={t('home.cash')}
            value={format.money(home.drawers.reduce((s, d) => s + d.expectedFils, 0))}
            note={
              home.drawers.length === 0
                ? t('home.no_drawer')
                : home.drawers.map((d) => `${d.name}: ${d.person}`).join(' · ')
            }
          />
        )}
      </div>

      {quiet && (
        <EmptyState
          title={t('home.empty')}
          body={t('home.empty_body')}
          action={<LinkButton to="/pos">{t('report.empty_action')}</LinkButton>}
        />
      )}

      {home.hours.length > 0 && (
        <Card>
          <ColumnChart
            title={t('home.by_hour')}
            legend={{ now: t('home.today'), before: t('home.week_ago') }}
            points={home.hours.map((h) => ({
              key: String(h.hour),
              label: String(h.hour),
              value: h.salesFils,
              before: h.lastWeekFils,
              detail: `${h.hour}:00 · ${format.money(h.salesFils)} · ${t('home.week_ago')} ${format.money(h.lastWeekFils)}`,
            }))}
          />
        </Card>
      )}

      <ActAndAsk home={home} />
      <Sellers home={home} />
      <div className="flex flex-wrap gap-2">
        <LinkButton to="/reports" variant="secondary">
          {t('home.all_reports')}
        </LinkButton>
        <LinkButton to="/reports/forecast" variant="secondary">
          {t('report.forecast')}
        </LinkButton>
      </div>
    </>
  )
}

function Attention({ items }: { items: AttentionItem[] }) {
  const t = useT('insights')
  return (
    <section aria-labelledby="attention-title" data-testid="attention">
      <h2 id="attention-title" className="mb-2 font-semibold">
        {t('home.attention')}
      </h2>
      <ul className="grid gap-2">
        {items.map((item) => {
          const Icon = item.severity === 'critical' ? CircleAlert : AlertTriangle
          return (
            <li key={item.kind}>
              <Link
                to={item.link}
                className={cx(
                  'flex min-h-14 items-center gap-3 rounded-card border border-line p-3',
                  item.severity === 'critical' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn',
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="flex-1 font-medium">{t(`attention.${item.kind}`, item.params)}</span>
                <ChevronRight className="size-5 shrink-0 rtl:rotate-180" aria-hidden />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Sellers({ home }: { home: OwnerHome }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const [kind, setKind] = useState<'food' | 'drinks'>('food')
  const rows = (list: OwnerHome['best']['food']) =>
    list.map((s) => ({
      key: s.key,
      name: localName(s),
      value: s.qty,
      text: `${format.number(s.qty / 1000)} · ${format.money(s.netFils)}`,
    }))
  if (home.best.food.length + home.best.drinks.length === 0) return null
  return (
    <Card>
      <div className="grid gap-4" data-testid="sellers">
        <ChipGroup
          label={t('home.sellers')}
          value={[kind]}
          onChange={(v) => {
            const next = v.find((x) => x !== kind)
            if (next) setKind(next as 'food' | 'drinks')
          }}
          options={(['food', 'drinks'] as const).map((g) => ({ value: g, label: t(`group.${g}`) }))}
        />
        <p className="text-sm text-ink-soft">
          {t('home.sellers_since', { date: format.date(home.sellersFrom) })}
        </p>
        <div className="grid gap-5 sm:grid-cols-2">
          {(['best', 'worst'] as const).map((which) => (
            <div key={which} className="grid content-start gap-2">
              <h3 className="font-semibold">{t(`home.${which}`)}</h3>
              {home[which][kind].length === 0 ? (
                <p className="text-sm text-ink-soft">{t('home.none_sold')}</p>
              ) : (
                <BarList label={t(`home.${which}`)} rows={rows(home[which][kind])} />
              )}
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}
