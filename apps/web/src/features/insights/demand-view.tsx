import { type DemandForecast, insightsApi } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, EmptyState, QueryView, SelectField, Table, TextField } from '@/shared/ui'

const PARTS = ['morning', 'midday', 'evening', 'late'] as const

/** What each dish is expected to sell on one day, and what that is based on. */
export function DemandView() {
  const t = useT('insights')
  const { me, branch } = useSession()
  const localName = useLocalName()
  const format = useFormat()
  const [branchId, setBranchId] = useState(branch.id)
  const [date, setDate] = useState(() => addDays(businessDay(new Date(), branch.closingHour), 1))
  const query = useApi(insightsApi.demand, { query: { branchId, date } })
  const portions = (milli: number) => (milli === 0 ? '–' : format.number(milli / 1_000))

  const basis = (data: DemandForecast) =>
    [
      t('demand.based_on', { count: data.basedOn.length, dates: data.basedOn.map(format.date).join('، ') }),
      data.bookedGuests > 0
        ? t('demand.booked', { booked: data.bookedGuests, usual: data.usualGuests })
        : t('demand.usual', { usual: data.usualGuests }),
      data.bookingBp !== 10_000 && t('demand.raised', { percent: format.percent(data.bookingBp - 10_000) }),
      data.seasonBp === null
        ? data.kind === 'normal' && t('demand.no_season')
        : t('demand.season', { percent: format.percent(data.seasonBp) }),
      data.miss.bp === null
        ? t('demand.not_judged')
        : t('demand.miss', { percent: format.percent(data.miss.bp), count: data.miss.days }),
    ].filter((line): line is string => Boolean(line))

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3" data-no-print>
        <div className="w-44">
          <TextField
            type="date"
            label={t('demand.day')}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </div>
        {me.branches.length > 1 && (
          <div className="w-52">
            <SelectField
              label={t('common:branch')}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
            />
          </div>
        )}
      </div>
      <QueryView query={query}>
        {(data) => {
          const special = data.holiday
            ? localName(data.holiday)
            : data.kind === 'ramadan' && t('forecast.ramadan')
          if (data.basedOn.length === 0 && data.dishes.length === 0) {
            return (
              <EmptyState
                title={t('demand.not_enough')}
                body={t(`demand.needs_${data.kind}`, { count: data.needed })}
              />
            )
          }
          return (
            <div className="grid gap-4">
              {special && (
                <p>
                  <Badge tone="info">{special}</Badge>
                </p>
              )}
              {data.basedOn.length === 0 ? (
                <p className="text-ink-soft">{t('demand.events_only')}</p>
              ) : (
                <ul className="grid gap-1 text-ink-soft" data-testid="demand-basis">
                  {basis(data).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <Table
                caption={t('report.dishes')}
                rows={data.dishes}
                rowKey={(d) => d.menuItemId}
                columns={[
                  {
                    key: 'dish',
                    header: t('demand.dish'),
                    cell: (d) => (
                      <>
                        {localName(d)}
                        {d.eventQty > 0 && (
                          <span className="block text-sm text-ink-soft">
                            {t('demand.for_events', { count: d.eventQty / 1_000 })}
                          </span>
                        )}
                      </>
                    ),
                  },
                  ...PARTS.map((part, i) => ({
                    key: part,
                    header: t(`demand.${part}`),
                    align: 'end' as const,
                    optional: true,
                    cell: (d: DemandForecast['dishes'][number]) => (
                      <span className="num">{portions(d.parts[i] ?? 0)}</span>
                    ),
                  })),
                  {
                    key: 'total',
                    header: t('demand.total'),
                    align: 'end',
                    cell: (d) => <span className="font-semibold num">{portions(d.totalQty)}</span>,
                  },
                  {
                    key: 'miss',
                    header: t('demand.off_by'),
                    align: 'end',
                    cell: (d) => (
                      <span className="num">{d.missBp === null ? '–' : format.percent(d.missBp)}</span>
                    ),
                  },
                ]}
              />
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
