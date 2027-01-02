import { insightsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge, EmptyState, LinkButton, QueryView, SelectField } from '@/shared/ui'
import { ColumnChart } from './charts.tsx'

export function ForecastView() {
  const t = useT('insights')
  const { me, branch } = useSession()
  const localName = useLocalName()
  const [branchId, setBranchId] = useState(branch.id)
  const query = useApi(insightsApi.forecast, { query: { branchId } })
  const format = useFormat()
  const { lang } = useI18n()
  const [chosen, setChosen] = useState<string | null>(null)
  const weekday = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
    weekday: 'long',
    timeZone: 'Asia/Dubai',
  })
  const dayName = (date: string) => weekday.format(new Date(`${date}T12:00:00+04:00`))
  return (
    <>
      {me.branches.length > 1 && (
        <div className="mb-4 w-52">
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        </div>
      )}
      <QueryView query={query}>
        {(data) => {
          if (data.days.every((d) => d.basedOn === 0) && data.lastWeek.every((d) => d.actualFils === 0)) {
            return (
              <EmptyState
                title={t('forecast.empty')}
                body={t('forecast.empty_body')}
                action={<LinkButton to="/pos">{t('report.empty_action')}</LinkButton>}
              />
            )
          }
          const day = data.days.find((d) => d.date === chosen) ?? data.days[0]
          return (
            <div className="grid gap-4 lg:max-w-3xl">
              <p className="text-ink-soft">
                {data.missBp === null
                  ? t('forecast.not_judged')
                  : t('forecast.miss', { percent: format.percent(data.missBp) })}
              </p>
              <ul className="grid gap-2">
                {data.days.map((d) => (
                  <li key={d.date}>
                    <button
                      type="button"
                      aria-pressed={d.date === day?.date}
                      onClick={() => setChosen(d.date)}
                      className={cx(
                        'flex w-full flex-wrap items-center justify-between gap-2 rounded-card border bg-surface p-3 text-start',
                        d.date === day?.date ? 'border-brand' : 'border-line',
                      )}
                    >
                      <span className="font-medium">
                        {dayName(d.date)}{' '}
                        <span className="font-normal text-ink-soft">{format.date(d.date)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        {d.special && <Badge tone="info">{t(`forecast.${d.special}`)}</Badge>}
                        {d.town.titles.length > 0 && (
                          <Badge tone="info">
                            {d.town.liftBp
                              ? t(d.town.liftBp < 0 ? 'forecast.town_less' : 'forecast.town_more', {
                                  titles: d.town.titles.join(', '),
                                  percent: format.percent(Math.abs(d.town.liftBp)),
                                })
                              : t('forecast.town', { titles: d.town.titles.join(', ') })}
                          </Badge>
                        )}
                        {d.basedOn > 0 && d.basedOn < 3 && <Badge tone="warn">{t('forecast.rough')}</Badge>}
                        <span className="text-lg font-semibold num">
                          {d.basedOn === 0 ? t('forecast.unknown') : format.money(d.salesFils)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {day && (day.bookedGuests > 0 || day.eventsFils > 0) && (
                <ul className="grid gap-1" data-testid="booked-value">
                  {day.bookedGuests > 0 && (
                    <li>
                      {day.bookedValueFils === null
                        ? t('forecast.booked', { count: day.bookedGuests })
                        : t('forecast.booked_value', {
                            count: day.bookedGuests,
                            amount: format.money(day.bookedValueFils),
                            each: format.money(data.perGuestFils ?? 0),
                          })}
                    </li>
                  )}
                  {day.eventsFils > 0 && (
                    <li>{t('forecast.events_value', { amount: format.money(day.eventsFils) })}</li>
                  )}
                </ul>
              )}
              {day && day.hours.length > 0 && (
                <div className="rounded-card border border-line bg-surface p-4">
                  <ColumnChart
                    title={t('forecast.by_hour', { day: dayName(day.date) })}
                    points={day.hours.map((h) => ({
                      key: String(h.hour),
                      label: String(h.hour),
                      value: h.salesFils,
                      detail: `${h.hour}:00 · ${format.money(h.salesFils)}`,
                    }))}
                  />
                </div>
              )}
              <div className="rounded-card border border-line bg-surface p-4">
                <ColumnChart
                  title={t('forecast.last_week')}
                  legend={{ now: t('forecast.happened'), before: t('forecast.expected') }}
                  points={data.lastWeek.map((d) => ({
                    key: d.date,
                    label: dayName(d.date).slice(0, 3),
                    value: d.actualFils,
                    before: d.expectedFils,
                    detail: `${dayName(d.date)}: ${t('forecast.happened')} ${format.money(d.actualFils)} · ${t('forecast.expected')} ${format.money(d.expectedFils)}`,
                  }))}
                />
              </div>
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
