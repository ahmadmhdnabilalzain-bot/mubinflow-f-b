import { insightsApi, type LostSales } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, ExportButton, PrintButton, QueryView, Stat, Table } from '@/shared/ui'
import { useReportFilter } from './filters.tsx'

type Dish = LostSales['dishes'][number]

/** What was not sold because a dish was out, the kitchen too slow or no table was free. */
export function LostView() {
  const t = useT('insights')
  const localName = useLocalName()
  const format = useFormat()
  const { query: filter, bar } = useReportFilter('insights.view', { comparable: false })
  const { from, to, branchId } = filter
  const query = useApi(insightsApi.lost, {
    query: { from, to, ...(branchId ? { branchId } : {}) },
    keepPrevious: true,
  })
  const money = (fils: number | null) => (fils === null ? '–' : format.money(fils))
  const hours = (d: Dish) => format.number(Math.round(d.minutesOut / 6) / 10)
  const portions = (d: Dish) => format.number(Math.round(d.qty / 100) / 10)

  return (
    <>
      {bar}
      <QueryView query={query}>
        {(data) => {
          if (data.dishes.length === 0 && data.kitchen.lines === 0 && data.tables.parties === 0) {
            return <EmptyState title={t('lost.empty')} body={t('lost.empty_body')} />
          }
          const dishesFils = data.dishes.reduce((n, d) => n + (d.fils ?? 0), 0)
          return (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-soft">{t('lost.basis')}</p>
                <div className="flex gap-2" data-no-print>
                  <ExportButton
                    fileName={`lost-sales-${from}-${to}`}
                    rows={data.dishes}
                    columns={[
                      { header: t('lost.dish'), value: localName },
                      { header: t('lost.hours'), kind: 'number', value: (d) => d.minutesOut / 60 },
                      { header: t('lost.portions'), kind: 'number', value: (d) => d.qty / 1_000 },
                      { header: t('lost.value'), kind: 'money', value: (d) => d.fils },
                    ]}
                  />
                  <PrintButton />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="lost-totals">
                <Stat label={t('lost.total')} value={format.money(data.totalFils)} />
                <Stat label={t('lost.out')} value={format.money(dishesFils)} />
                <Stat
                  label={t('lost.kitchen')}
                  value={format.money(data.kitchen.fils)}
                  note={t('lost.kitchen_note', { count: data.kitchen.lines })}
                />
                <Stat
                  label={t('lost.tables')}
                  value={money(data.tables.fils)}
                  note={t('lost.tables_note', {
                    count: data.tables.parties,
                    guests: data.tables.guests,
                  })}
                />
              </div>
              {data.dishes.length > 0 && (
                <Table
                  caption={t('lost.out')}
                  rows={data.dishes}
                  rowKey={(d) => d.menuItemId}
                  columns={[
                    { key: 'dish', header: t('lost.dish'), cell: localName },
                    {
                      key: 'hours',
                      header: t('lost.hours'),
                      align: 'end',
                      cell: (d) => <span className="num">{hours(d)}</span>,
                    },
                    {
                      key: 'portions',
                      header: t('lost.portions'),
                      align: 'end',
                      cell: (d) => <span className="num">{d.fils === null ? '–' : portions(d)}</span>,
                    },
                    {
                      key: 'value',
                      header: t('lost.value'),
                      align: 'end',
                      cell: (d) => <span className="font-semibold num">{money(d.fils)}</span>,
                    },
                  ]}
                />
              )}
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
